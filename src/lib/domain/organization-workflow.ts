import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type DbClient =
  | Awaited<ReturnType<typeof createSupabaseServerClient>>
  | NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

const MAX_ORGANIZATION_ADMINS = 4;

export class InviteAcceptanceError extends Error {
  constructor(message: string, readonly invitePending: boolean) {
    super(message);
  }
}

export async function acceptOrganizationInvite(params: {
  supabase: DbClient;
  inviteId: string;
  organizationId: string;
  invitedEmail: string;
  userId: string;
}) {
  const { supabase, inviteId, organizationId, invitedEmail, userId } = params;

  const { count: currentAdmins, error: adminCountError } = await supabase
    .from("organization_admins")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);

  if (adminCountError || currentAdmins == null) {
    throw new InviteAcceptanceError("No pudimos verificar el cupo. Volvé a intentar.", true);
  }

  if (currentAdmins >= MAX_ORGANIZATION_ADMINS) {
    throw new InviteAcceptanceError("Este grupo ya alcanzó el máximo de 4 administradores.", true);
  }

  const acceptedAt = new Date().toISOString();
  const { data: acceptedInvite, error: acceptInviteError } = await supabase
    .from("organization_invites")
    .update({
      status: "accepted",
      accepted_by: userId,
      accepted_at: acceptedAt
    })
    .eq("id", inviteId)
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .eq("email", invitedEmail)
    .select("id")
    .maybeSingle();

  if (acceptInviteError) {
    throw acceptInviteError;
  }

  if (!acceptedInvite) {
    throw new InviteAcceptanceError("La invitación ya se usó o fue cancelada.", false);
  }

  const { error: insertMembershipError } = await supabase.from("organization_admins").insert({
    organization_id: organizationId,
    admin_id: userId,
    created_by: userId
  });

  if (insertMembershipError?.code === "23505") {
    const { data, error } = await supabase.from("organization_admins")
      .select("id").eq("organization_id", organizationId).eq("admin_id", userId).maybeSingle();
    if (error || !data) throw insertMembershipError;
  } else if (insertMembershipError) {
    // Sólo un rechazo explícito de PostgreSQL descarta que el alta haya quedado aplicada.
    if (["23502", "23503", "23514", "42501", "P0001"].includes(insertMembershipError.code)) {
      const { data: restored, error } = await supabase.from("organization_invites")
        .update({ status: "pending", accepted_by: null, accepted_at: null })
        .eq("id", inviteId)
        .eq("organization_id", organizationId)
        .eq("email", invitedEmail)
        .eq("status", "accepted")
        .eq("accepted_by", userId)
        .eq("accepted_at", acceptedAt)
        .select("id")
        .maybeSingle();
      if (!error && restored) {
        throw new InviteAcceptanceError("No pudimos darte acceso. Volvé a intentar.", true);
      }
    }
    throw insertMembershipError;
  }

  return {
    acceptedInviteId: inviteId
  };
}

export async function revokeOrganizationInvite(params: {
  supabase: DbClient;
  inviteId: string;
  organizationId: string;
}) {
  const { supabase, inviteId, organizationId } = params;
  const { data: revokedInvite, error } = await supabase
    .from("organization_invites")
    .update({
      status: "revoked"
    })
    .eq("id", inviteId)
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!revokedInvite) {
    throw new Error("La invitacion ya fue usada o cancelada.");
  }

  return {
    revokedInviteId: inviteId
  };
}

export async function deleteOrganizationDeep(params: {
  supabase: DbClient;
  organizationId: string;
}) {
  const { data, error } = await params.supabase.rpc("purge_group", {
    p_organization_id: params.organizationId
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function setOrganizationArchived(params: {
  supabase: DbClient;
  organizationId: string;
  archived: boolean;
}) {
  const { data, error } = await params.supabase.rpc("set_group_archived", {
    p_organization_id: params.organizationId,
    p_archived: params.archived
  });
  if (error) throw new Error(error.message);
  return data;
}
