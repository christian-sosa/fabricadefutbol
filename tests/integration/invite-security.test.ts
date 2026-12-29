import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../helpers/fake-supabase";
import { acceptInviteAction } from "@/app/invite/[token]/actions";

const { server, admin } = vi.hoisted(() => ({ server: vi.fn(), admin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: server }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: admin }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const token = "00000000-0000-4000-8000-000000000001";
const path = `/invite/${token}`;
const user = { id: "invited-user", email: "invited@example.test" };
const redirectTo = (url: string) => ({ digest: expect.stringContaining(`;${url};`) });
const groupsError = (message: string) => redirectTo(`/admin?view=groups&error=${encodeURIComponent(message)}`);
const inviteError = (message: string) => redirectTo(`${path}?error=${encodeURIComponent(message)}`);
const fullError = inviteError("Este grupo ya alcanzó el máximo de 4 administradores. La invitación sigue pendiente hasta que venza. Volvé a intentar si se libera un lugar.");

function fixture({ archived = false, limit = false, profileError = false } = {}) {
  const organization = { id: "org", slug: "grupo", archived_at: archived ? "2026-09-14T00:00:00Z" : null };
  const session = createFakeSupabase({ organizations: [organization] });
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null });
  const mfa = { getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel: "aal1" } }) };
  const sessionRpc = vi.spyOn(session.client, "rpc");
  server.mockReturnValue({ ...session.client, auth: { getUser, mfa } });

  const fake = createFakeSupabase({
    organizations: [organization],
    organization_invites: [{ id: "invite", organization_id: "org", email: user.email, status: "pending", invite_token: token }],
    queryFailures: profileError ? { admins: { upsert: "Detalle privado" } } : {}
  });
  const from = vi.spyOn(fake.client, "from");
  const acceptance = vi.fn().mockResolvedValue({ data: "accepted", error: null });
  const privilegedClient = {
    ...fake.client,
    rpc(name: string, args: unknown) {
      if (name === "consume_shared_rate_limit") {
        return { data: { allowed: !limit, remaining: 0, retryAfterMs: 60_000 }, error: null };
      }
      return acceptance(name, args);
    }
  };
  admin.mockReturnValue(privilegedClient);
  const form = new FormData();
  form.set("token", token);
  return { fake, form, getUser, acceptance, sessionRpc, from, privilegedClient };
}

describe("invitaciones con sesión y cliente privilegiado", () => {
  beforeEach(() => {
    server.mockReset();
    admin.mockReset();
  });

  it("rechaza una invitación limitada antes de leer datos o modificar perfiles", async () => {
    const { form, from, acceptance } = fixture({ limit: true });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(inviteError("Demasiados intentos seguidos. Volve a probar en 1 minuto."));
    expect(server).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(acceptance).not.toHaveBeenCalled();
  });

  it("no delega lecturas ni escrituras a la sesión si falta service_role tras validar el límite", async () => {
    const { form, acceptance, getUser, sessionRpc, privilegedClient } = fixture();
    admin.mockReturnValueOnce(privilegedClient).mockReturnValue(null);
    await expect(acceptInviteAction(form)).rejects.toMatchObject(inviteError("Volvé a abrir el enlace en unos minutos."));
    expect(server).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalled();
    expect(sessionRpc).not.toHaveBeenCalled();
    expect(acceptance).not.toHaveBeenCalled();
  });

  it("si la sesión venció, vuelve al login con el enlace original sin iniciar la aceptación", async () => {
    const { fake, form, getUser, acceptance } = fixture();
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Sesión vencida" } });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirectTo(`/admin/login?next=${encodeURIComponent(path)}`));
    expect(fake.table("admins")).toEqual([]);
    expect(acceptance).not.toHaveBeenCalled();
    expect(fake.table("organization_audit_events")).toEqual([]);
  });

  it("no escribe perfiles ni consume la invitación con MFA pendiente", async () => {
    const { fake, form, getUser, acceptance } = fixture();
    getUser.mockResolvedValue({ data: { user: { ...user, factors: [{ status: "verified" }] } } });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirectTo(`/admin/security?next=${encodeURIComponent(path)}`));
    expect(fake.table("admins")).toEqual([]);
    expect(acceptance).not.toHaveBeenCalled();
    expect(fake.table("organization_audit_events")).toEqual([]);
  });

  it("no modifica un grupo ya archivado aunque el cliente sea service_role", async () => {
    const { fake, form, acceptance } = fixture({ archived: true });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(inviteError("Este grupo no está disponible para aceptar invitaciones."));
    expect(fake.table("admins")).toEqual([]);
    expect(acceptance).not.toHaveBeenCalled();
  });

  it("si la sesión cambió no escribe ni expone correos en la URL", async () => {
    const { fake, form, getUser, acceptance } = fixture();
    getUser.mockResolvedValue({ data: { user: { id: "other-id", email: "other@example.test" } }, error: null });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirectTo(path));
    expect(fake.table("admins")).toEqual([]);
    expect(acceptance).not.toHaveBeenCalled();
    expect(fake.table("organization_audit_events")).toEqual([]);
  });

  it("no consume el enlace si falla el alta del perfil", async () => {
    const { fake, form, acceptance } = fixture({ profileError: true });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(inviteError("No pudimos preparar tu cuenta. Volvé a intentar."));
    expect(acceptance).not.toHaveBeenCalled();
    expect(fake.table("organization_audit_events")).toEqual([]);
  });

  it("usa los identificadores verificados, prepara el perfil antes de la RPC y audita la aceptación", async () => {
    const { fake, form, acceptance, sessionRpc, from } = fixture();
    form.set("userId", "otra-cuenta");
    form.set("organizationId", "otro-grupo");
    form.set("inviteId", "otro-enlace");
    let profileAtCall: unknown;
    acceptance.mockImplementationOnce(async () => {
      profileAtCall = fake.table("admins");
      return { data: "accepted", error: null };
    });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirectTo("/admin?org=grupo"));

    expect(profileAtCall).toMatchObject([{ id: user.id }]);
    expect(sessionRpc).not.toHaveBeenCalled();
    expect(acceptance).toHaveBeenCalledExactlyOnceWith("accept_organization_invite", {
      p_organization_id: "org", p_invite_id: "invite", p_invite_token: token, p_user_id: user.id
    });
    expect(from).not.toHaveBeenCalledWith("organization_admins");
    expect(fake.table("organization_audit_events")).toMatchObject([{
      organization_id: "org", event_type: "organization.admin_invite.accepted", actor_admin_id: user.id,
      target_admin_id: user.id, entity_type: "organization_invite", entity_id: "invite"
    }]);
  });

  it.each(["accepted", "full"])("pide a PostgREST conservar el nombre de un perfil existente (%s)", async (status) => {
    const { form, acceptance, privilegedClient } = fixture();
    acceptance.mockResolvedValue({ data: status, error: null });
    const requests: Request[] = [];
    const client = createClient("https://fixture.example.test", "test-key", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async (url, init) => {
        requests.push(new Request(url, init));
        return new Response(null, { status: 201 });
      } }
    });
    admin.mockReturnValue({
      ...privilegedClient,
      from: (table: Parameters<typeof privilegedClient.from>[0]) =>
        table === "admins" ? client.from(table) : privilegedClient.from(table)
    });

    await expect(acceptInviteAction(form)).rejects.toMatchObject(status === "full" ? fullError : redirectTo("/admin?org=grupo"));
    expect(acceptance).toHaveBeenCalledOnce();
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("POST");
    expect(new URL(request.url).searchParams.get("on_conflict")).toBe("id");
    expect(request.headers.get("prefer")).toContain("resolution=ignore-duplicates");
    expect(await request.json()).toMatchObject({ id: user.id, display_name: "invited" });
  });

  it.each([
    ["full", fullError],
    ["email_mismatch", inviteError("La cuenta no coincide con la invitación. Ingresá con la cuenta que la recibió.")],
    ["unavailable", groupsError("La invitación ya se usó o fue cancelada.")],
    ["archived", groupsError("El grupo está archivado. Pedile a quien lo organiza que lo restaure.")],
    ["expired", groupsError("La invitación venció. Pedile un enlace nuevo a quien organiza el grupo.")]
  ] as const)("explica el rechazo de la base al aceptar (%s) y no audita un éxito", async (status, redirect) => {
    const { fake, form, acceptance } = fixture();
    acceptance.mockResolvedValue({ data: status, error: null });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirect);
    expect(acceptance).toHaveBeenCalledOnce();
    expect(fake.table("organization_audit_events")).toEqual([]);
  });

  it("si la segunda aceptación quedó sin efecto, audita sólo la primera", async () => {
    const { fake, form, acceptance } = fixture();
    acceptance.mockResolvedValueOnce({ data: "accepted", error: null }).mockResolvedValueOnce({ data: "unavailable", error: null });
    await expect(acceptInviteAction(form)).rejects.toMatchObject(redirectTo("/admin?org=grupo"));
    await expect(acceptInviteAction(form)).rejects.toMatchObject(groupsError("La invitación ya se usó o fue cancelada."));
    expect(acceptance).toHaveBeenCalledTimes(2);
    expect(fake.table("organization_audit_events")).toHaveLength(1);
  });

  it.each(["23503", "23505", "PGRST202", "network", "unexpected", "inconsistent"])(
    "no reintenta la operación ni escribe directamente al fallar la RPC (%s)", async (failure) => {
      const { fake, form, acceptance, from } = fixture();
      if (failure === "network") acceptance.mockRejectedValue(new Error("Detalle privado de red"));
      else if (failure === "unexpected") acceptance.mockResolvedValue({ data: "Detalle privado", error: null });
      else if (failure === "inconsistent") acceptance.mockResolvedValue({ data: "accepted", error: { message: "Error" } });
      else acceptance.mockResolvedValue({ data: null, error: { code: failure, message: "Detalle privado de la base" } });
      await expect(acceptInviteAction(form)).rejects.toMatchObject(groupsError(
        "No pudimos confirmar el acceso. Revisá tus grupos y, si el grupo no aparece, volvé a abrir la invitación."
      ));
      expect(acceptance).toHaveBeenCalledOnce();
      expect(from).not.toHaveBeenCalledWith("organization_admins");
      expect(from.mock.calls.filter(([table]) => table === "organization_invites")).toHaveLength(1);
      expect(fake.table("organization_audit_events")).toEqual([]);
    }
  );
});
