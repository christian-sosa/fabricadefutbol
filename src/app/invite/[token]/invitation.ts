import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const invitationToken = z.string().uuid();

const invalid = {
  ok: false,
  title: "Invitación inválida",
  message: "El enlace está incompleto, ya se usó o fue cancelado. Pedile un enlace nuevo a quien organiza el grupo."
} as const;
const unavailable = {
  ok: false,
  title: "No pudimos verificar la invitación",
  message: "Volvé a abrir el enlace en unos minutos."
} as const;

export async function readInvitation(token: string) {
  if (!invitationToken.safeParse(token).success) return invalid;
  const privilegedSupabase = createSupabaseAdminClient();
  if (!privilegedSupabase) return unavailable;
  const supabase = await createSupabaseServerClient();
  const { data: invite, error } = await privilegedSupabase
    .from("organization_invites")
    .select("id, organization_id, email, expires_at")
    .eq("invite_token", token)
    .eq("status", "pending")
    .maybeSingle();
  if (error) return unavailable;
  if (!invite) return invalid;
  if (invite.expires_at && !(Date.parse(invite.expires_at) > Date.now())) {
    return {
      ok: false,
      title: "Invitación vencida",
      message: "Este enlace ya venció. Pedile una nueva invitación a quien organiza el grupo."
    } as const;
  }
  const { data: organization, error: groupError } = await privilegedSupabase
    .from("organizations").select("id, name, archived_at").eq("id", invite.organization_id).maybeSingle();
  if (groupError) return unavailable;
  if (!organization || organization.archived_at) {
    return {
      ok: false,
      title: "Grupo no disponible",
      message: "Este grupo no está disponible para aceptar invitaciones."
    } as const;
  }
  return { ok: true, supabase, privilegedSupabase, invite, organization } as const;
}
