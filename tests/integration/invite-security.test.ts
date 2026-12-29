import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../helpers/fake-supabase";

const { factory, requiresMfa, audit, limit } = vi.hoisted(() => ({
  factory: vi.fn(), requiresMfa: vi.fn(), audit: vi.fn(), limit: vi.fn()
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: factory }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: factory }));
vi.mock("@/lib/auth/mfa", () => ({ requiresMfaVerification: requiresMfa }));
vi.mock("@/lib/auth/admin", () => ({ getOrganizationQueryKeyById: async () => "grupo" }));
vi.mock("@/lib/action-rate-limit", () => ({ ACTION_RATE_LIMITS: { acceptInvite: {} }, checkActionRateLimit: limit, formatActionRateLimitMessage: () => "Esperá" }));
vi.mock("@/lib/domain/organization-audit", () => ({ recordOrganizationAuditEvent: audit }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
import { acceptInviteAction } from "@/app/invite/[token]/actions";

const token = "00000000-0000-4000-8000-000000000001";
function fixture(archived = false) {
  const fake = createFakeSupabase({
    authUser: { id: "invited-user", email: "invited@example.test" },
    organizations: [{ id: "org", archived_at: archived ? "2026-09-14T00:00:00Z" : null }],
    organization_invites: [{ id: "invite", organization_id: "org", email: "invited@example.test", status: "pending", invite_token: token }]
  });
  factory.mockReturnValue(fake.client);
  const form = new FormData(); form.set("token", token);
  return { fake, form };
}

function rejectMembership(fake: ReturnType<typeof createFakeSupabase>, code: string, concurrentChange?: Record<string, unknown>) {
  factory.mockReturnValue({
    ...fake.client,
    from(table: Parameters<typeof fake.client.from>[0]) {
      const query = fake.client.from(table);
      if (table !== "organization_admins") return query;
      return Object.assign(query, {
        async insert() {
          if (concurrentChange) {
            await fake.client.from("organization_invites").update(concurrentChange).eq("id", "invite");
          }
          return { error: { code, message: "Detalle privado de la base" } };
        }
      });
    }
  });
}

describe("invitaciones con sesión y cliente privilegiado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requiresMfa.mockResolvedValue(false);
    limit.mockReset().mockResolvedValue({ allowed: true });
  });

  it("rechaza una invitación limitada antes de leer datos o modificar perfiles", async () => {
    const { fake, form } = fixture();
    const read = vi.spyOn(fake.client, "from");
    limit.mockResolvedValue({ allowed: false, retryAfterMs: 60_000 });

    await expect(acceptInviteAction(form)).rejects.toThrow(
      `redirect:/invite/${token}?error=${encodeURIComponent("Esperá")}`
    );

    expect(factory).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(requiresMfa).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(fake.table("admins")).toEqual([]);
    expect(fake.table("organization_admins")).toEqual([]);
    expect(fake.table("organization_invites")[0].status).toBe("pending");
  });
  it("no escribe perfiles ni consume la invitación con MFA pendiente", async () => {
    const { fake, form } = fixture(); requiresMfa.mockResolvedValue(true);
    await expect(acceptInviteAction(form)).rejects.toThrow(`redirect:/admin/security?next=${encodeURIComponent(`/invite/${token}`)}`);
    expect(fake.table("admins")).toEqual([]);
    expect(fake.table("organization_admins")).toEqual([]);
    expect(fake.table("organization_invites")[0].status).toBe("pending");
    expect(audit).not.toHaveBeenCalled();
  });
  it("no modifica un grupo archivado aunque el cliente sea service_role", async () => {
    const { fake, form } = fixture(true);
    await expect(acceptInviteAction(form)).rejects.toThrow(`redirect:/invite/${token}?error=`);
    expect(fake.table("admins")).toEqual([]);
    expect(fake.table("organization_admins")).toEqual([]);
    expect(fake.table("organization_invites")[0].status).toBe("pending");
  });
  it("si la sesión cambió no escribe ni expone correos en la URL", async () => {
    const { fake, form } = fixture();
    vi.spyOn(fake.client.auth, "getUser").mockResolvedValue({
      data: { user: { id: "other-id", email: "other@example.test" } }, error: null
    });
    await expect(acceptInviteAction(form)).rejects.toThrow(new Error(`redirect:/invite/${token}`));
    expect(fake.table("admins")).toEqual([]);
    expect(fake.table("organization_admins")).toEqual([]);
    expect(fake.table("organization_invites")[0].status).toBe("pending");
    expect(audit).not.toHaveBeenCalled();
  });
  it("conserva la aceptación explícita con sesión verificada y grupo activo", async () => {
    const { fake, form } = fixture();
    await expect(acceptInviteAction(form)).rejects.toThrow("redirect:/admin?org=grupo");
    expect(fake.table("admins")).toHaveLength(1);
    expect(fake.table("organization_admins")).toMatchObject([{ organization_id: "org", admin_id: "invited-user" }]);
    expect(fake.table("organization_invites")).toMatchObject([{ status: "accepted", accepted_by: "invited-user" }]);
    expect(audit).toHaveBeenCalledOnce();
  });
  it("explica el cupo y deja pendiente la invitación", async () => {
    const { fake, form } = fixture();
    await fake.client.from("organization_admins").insert([1, 2, 3, 4].map((id) => ({ organization_id: "org", admin_id: String(id) })));
    await expect(acceptInviteAction(form)).rejects.toThrow(new Error(
      `redirect:/invite/${token}?error=${encodeURIComponent("Este grupo ya alcanzó el máximo de 4 administradores.")}`
    ));
    expect(fake.table("organization_admins")).toHaveLength(4);
    expect(fake.table("organization_invites")[0].status).toBe("pending");
    expect(audit).not.toHaveBeenCalled();
  });
  it("dos envíos simultáneos dan un solo acceso y explican el segundo en Mis grupos", async () => {
    const { fake, form } = fixture();
    const outcomes = await Promise.all([form, form].map((data) => acceptInviteAction(data).catch((error: Error) => error.message)));
    expect(outcomes.sort()).toEqual([
      "redirect:/admin?org=grupo",
      `redirect:/admin?view=groups&error=${encodeURIComponent("La invitación ya se usó o fue cancelada.")}`
    ]);
    expect(fake.table("organization_admins")).toHaveLength(1);
    expect(audit).toHaveBeenCalledOnce();
  });
  it("restaura el enlace sólo al confirmar que la base rechazó el alta", async () => {
    const { fake, form } = fixture();
    rejectMembership(fake, "23503");
    await expect(acceptInviteAction(form)).rejects.toThrow(new Error(
      `redirect:/invite/${token}?error=${encodeURIComponent("No pudimos darte acceso. Volvé a intentar.")}`
    ));
    expect(fake.table("organization_admins")).toEqual([]);
    expect(fake.table("organization_invites")).toMatchObject([{ status: "pending", accepted_by: null, accepted_at: null }]);
    expect(audit).not.toHaveBeenCalled();
  });
  it("admite un duplicado si la membresía ya pertenece a esa cuenta y ese grupo", async () => {
    const { fake, form } = fixture();
    await fake.client.from("organization_admins").insert({ organization_id: "org", admin_id: "invited-user" });
    rejectMembership(fake, "23505");
    await expect(acceptInviteAction(form)).rejects.toThrow(new Error("redirect:/admin?org=grupo"));
    expect(fake.table("organization_admins")).toHaveLength(1);
    expect(fake.table("organization_invites")).toMatchObject([{ status: "accepted", accepted_by: "invited-user" }]);
    expect(audit).toHaveBeenCalledOnce();
  });
  it.each([
    { code: "", change: {} },
    { code: "23505", change: {} },
    { code: "23503", change: { accepted_by: "otro" } },
    { code: "23503", change: { accepted_at: "2030-01-01T00:00:00.000Z" } }
  ])("no reabre ante incertidumbre o cambios posteriores ($code, $change)", async ({ code, change }) => {
    const { fake, form } = fixture();
    if (code === "23505") {
      await fake.client.from("organization_admins").insert([
        { organization_id: "otro-grupo", admin_id: "invited-user" },
        { organization_id: "org", admin_id: "otro-usuario" }
      ]);
    }
    rejectMembership(fake, code, Object.keys(change).length ? change : undefined);
    await expect(acceptInviteAction(form)).rejects.toThrow(new Error(
      `redirect:/admin?view=groups&error=${encodeURIComponent("No pudimos confirmar el acceso. Revisá tus grupos y, si falta, pedí otra invitación.")}`
    ));
    expect(fake.table("organization_invites")).toMatchObject([{ status: "accepted", ...change }]);
    expect(audit).not.toHaveBeenCalled();
  });
});
