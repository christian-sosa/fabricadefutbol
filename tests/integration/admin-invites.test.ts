import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../helpers/fake-supabase";
import { inviteOrganizationAdminAction } from "@/app/admin/(panel)/actions";
import { getOrganizationAdminData } from "@/lib/queries/admin";

const clients = vi.hoisted(() => ({ server: vi.fn(), admin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: clients.server }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: clients.admin }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const org = "11111111-1111-4111-8111-111111111111";
const now = "2026-04-02T12:00:00.000Z";
const tomorrow = "2026-04-03T12:00:00.000Z";
const active = { organization_id: org, email: "vigente@example.test", status: "pending", expires_at: tomorrow };
const expired = { ...active, email: "INVITADO@example.test", expires_at: now };

function fixture(invites: Record<string, unknown>[]) {
  const db = createFakeSupabase({
    authUser: { id: "owner", email: "owner@example.test" },
    admins: [{ id: "owner", display_name: "Manu" }],
    organizations: [{ id: org, slug: "viernes", created_by: "owner", archived_at: null }],
    organization_admins: [{ admin_id: "owner", organization_id: org }],
    organization_invites: invites
  });
  clients.server.mockResolvedValue(db.client);
  const getUserById = vi.fn(async (id: string) => ({
    data: { user: { id, email: id === "owner" ? "owner@example.test" : "INVITADO@example.test" } },
    error: null
  }));
  clients.admin.mockReturnValue({
    ...db.client,
    auth: { admin: { getUserById, listUsers: async () => ({ data: { users: [] }, error: null }) } },
    rpc: async () => ({ data: { allowed: true, remaining: 7, retryAfterMs: 0 }, error: null })
  });
  const form = new FormData();
  form.set("organizationId", org);
  form.set("email", "invitado@example.test");
  return { db, form, getUserById };
}

describe("invitaciones del equipo administrador", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(now)); });
  afterEach(() => vi.useRealTimers());

  it("permite una invitación nueva al vencer la anterior y conserva invitaciones vigentes, aceptadas y de otro grupo", async () => {
    const { db, form } = fixture([
      { ...expired, id: "vieja" }, { ...active, id: "vigente" },
      { ...active, email: "otra@example.test", id: "otra" },
      { ...expired, id: "externa", organization_id: "otro-grupo" },
      { ...expired, id: "usada", status: "accepted" }
    ]);
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({ digest: expect.stringContaining("/admin/admins?org=viernes;") });
    expect(db.find("organization_invites", (row) => row.id === "vieja")?.status).toBe("revoked");
    expect(db.find("organization_invites", (row) => row.id === "externa")?.status).toBe("pending");
    expect(db.find("organization_invites", (row) => row.id === "usada")?.status).toBe("accepted");
    const { pendingInvites } = await getOrganizationAdminData(org);
    expect(pendingInvites).toHaveLength(3);
    expect(pendingInvites).toContainEqual(expect.objectContaining({ email: "invitado@example.test", status: "pending" }));
    expect(pendingInvites).toContainEqual(expect.objectContaining({ id: "vigente", expiresAt: tomorrow }));
  });

  it("no invita a un administrador del grupo aunque no aparezca en la primera página del directorio", async () => {
    const { db, form } = fixture([]);
    await db.client.from("organization_admins").insert({ admin_id: "otro-admin", organization_id: org });
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({ digest: expect.stringContaining(encodeURIComponent("Ese email ya administra")) });
    expect(db.table("organization_invites")).toHaveLength(0);
  });

  it("sigue contando las invitaciones vigentes para el límite de cuatro", async () => {
    const { db, form } = fixture([active, { ...active, email: "dos@example.test" }, { ...active, email: "tres@example.test" }]);
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({ digest: expect.stringContaining("4%20administradores") });
    expect(db.table("organization_invites")).toHaveLength(3);
  });

  it("explica el cupo si otra pestaña reservó el último lugar después del conteo", async () => {
    const { db, form } = fixture([active, { ...active, email: "dos@example.test" }]);
    clients.server.mockResolvedValue({
      ...db.client,
      from(table: Parameters<typeof db.client.from>[0]) {
        const query = db.client.from(table);
        if (table === "organization_invites") {
          const error = { code: "23514", message: "No hay cupo para otra invitación." };
          vi.spyOn(query, "single").mockResolvedValue({
            data: null, error, count: null
          });
        }
        return query;
      }
    });
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({
      digest: expect.stringContaining(encodeURIComponent("máximo de 4 administradores"))
    });
    expect(db.table("organization_invites")).toHaveLength(2);
  });

  it("si la invitación se renueva durante la operación, no revoca el enlace vigente ni genera otro", async () => {
    const { db, form, getUserById } = fixture([{ ...expired, id: "renovada" }]);
    getUserById.mockImplementationOnce(async () => {
      await db.client.from("organization_invites").update({ expires_at: tomorrow }).eq("id", "renovada");
      return { data: { user: { id: "owner", email: "owner@example.test" } }, error: null };
    });
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({ digest: expect.stringContaining("/admin/admins?org=viernes&error=") });
    expect(db.table("organization_invites")).toEqual([expect.objectContaining({ status: "pending", expires_at: tomorrow })]);
  });

  it("informa de una invitación vigente sin crear una segunda para el mismo email", async () => {
    const { db, form } = fixture([{ ...expired, expires_at: tomorrow }]);
    await expect(inviteOrganizationAdminAction(form)).rejects.toMatchObject({ digest: expect.stringContaining(encodeURIComponent("invitación vigente")) });
    expect(db.table("organization_invites")).toHaveLength(1);
  });
});
