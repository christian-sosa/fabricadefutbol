import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type DbClient =
  | Awaited<ReturnType<typeof createSupabaseServerClient>>
  | NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export class InviteAcceptanceError extends Error {
  constructor(message: string, readonly invitePending: boolean) {
    super(message);
  }
}

export async function acceptOrganizationInvite(params: {
  supabase: Pick<NonNullable<ReturnType<typeof createSupabaseAdminClient>>, "rpc">;
  inviteId: string;
  organizationId: string;
  inviteToken: string;
  userId: string;
}) {
  const { data, error } = await params.supabase.rpc("accept_organization_invite", {
    p_organization_id: params.organizationId,
    p_invite_id: params.inviteId,
    p_invite_token: params.inviteToken,
    p_user_id: params.userId
  });

  // Sólo la transacción puede confirmar el alta. No compensar ni reintentar una respuesta incierta.
  if (error) throw new Error("No pudimos confirmar el acceso.");
  switch (data) {
    case "accepted":
      return { acceptedInviteId: params.inviteId };
    case "full":
      throw new InviteAcceptanceError(
        "Este grupo ya alcanzó el máximo de 4 administradores. La invitación sigue pendiente hasta que venza. Volvé a intentar si se libera un lugar.",
        true
      );
    case "email_mismatch":
      throw new InviteAcceptanceError("La cuenta no coincide con la invitación. Ingresá con la cuenta que la recibió.", true);
    case "unavailable":
      throw new InviteAcceptanceError("La invitación ya se usó o fue cancelada.", false);
    case "archived":
      throw new InviteAcceptanceError("El grupo está archivado. Pedile a quien lo organiza que lo restaure.", false);
    case "expired":
      throw new InviteAcceptanceError("La invitación venció. Pedile un enlace nuevo a quien organiza el grupo.", false);
    default:
      throw new Error("No pudimos confirmar el acceso.");
  }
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
