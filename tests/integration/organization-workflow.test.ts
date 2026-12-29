import { describe, expect, it } from "vitest";

import {
  acceptOrganizationInvite,
  deleteOrganizationDeep,
  revokeOrganizationInvite
} from "@/lib/domain/organization-workflow";
import { createFakeSupabase } from "../helpers/fake-supabase";

const ORG_ID = "org-1";

describe("organization workflow", () => {
  it("delega la aceptación al servidor con el token y sin enviar el email como prueba de identidad", async () => {
    const calls: unknown[] = [];
    const client = { rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return { data: "accepted", error: null };
    } };
    await expect(acceptOrganizationInvite({
      supabase: client as never, inviteId: "invite-1", organizationId: ORG_ID,
      inviteToken: "token-1", userId: "admin-invited"
    })).resolves.toEqual({ acceptedInviteId: "invite-1" });

    expect(calls).toEqual([{
      name: "accept_organization_invite",
      args: {
        p_organization_id: ORG_ID,
        p_invite_id: "invite-1",
        p_invite_token: "token-1",
        p_user_id: "admin-invited"
      }
    }]);
  });

  it.each([{ data: null }, { data: {} }, { data: "unexpected" }, { data: ["accepted"] }])("no da por aceptada una respuesta inválida ($data)", async ({ data }) => {
    const client = { rpc: async () => ({ data, error: null }) };
    await expect(acceptOrganizationInvite({
      supabase: client as never, inviteId: "invite-1", organizationId: ORG_ID,
      inviteToken: "token-1", userId: "admin-invited"
    })).rejects.toThrow("No pudimos confirmar el acceso.");
  });

  it("revoca una invitacion pendiente sin borrar quien la envio", async () => {
    const fake = createFakeSupabase({
      admins: [{ id: "admin-owner", display_name: "Admin Owner" }],
      organizations: [{ id: ORG_ID, name: "LQ1", slug: "lq1", created_by: "admin-owner" }],
      organization_invites: [
        {
          id: "invite-1",
          organization_id: ORG_ID,
          email: "nuevo@example.com",
          invited_by: "admin-owner",
          status: "pending"
        }
      ]
    });

    await expect(
      revokeOrganizationInvite({
        supabase: fake.client as never,
        inviteId: "invite-1",
        organizationId: ORG_ID
      })
    ).resolves.toEqual({ revokedInviteId: "invite-1" });

    expect(fake.table("organization_invites")).toEqual([
      expect.objectContaining({
        id: "invite-1",
        organization_id: ORG_ID,
        email: "nuevo@example.com",
        invited_by: "admin-owner",
        status: "revoked"
      })
    ]);
  });

  it("delega la purga completa a una sola transaccion RPC", async () => {
    const calls: unknown[] = [];
    const client = { rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return { data: { deletedOrganizationId: ORG_ID }, error: null };
    } };
    await expect(deleteOrganizationDeep({ supabase: client as never, organizationId: ORG_ID }))
      .resolves.toEqual({ deletedOrganizationId: ORG_ID });
    expect(calls).toEqual([{ name: "purge_group", args: { p_organization_id: ORG_ID } }]);
  });
  it("propaga un rechazo de la transaccion sin intentar borrar tablas por separado", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "Requiere MFA" } }) };
    await expect(deleteOrganizationDeep({ supabase: client as never, organizationId: ORG_ID })).rejects.toThrow("Requiere MFA");
  });
});
