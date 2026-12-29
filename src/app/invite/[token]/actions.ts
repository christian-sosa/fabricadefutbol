"use server";

import { redirect } from "next/navigation";
import { invitationToken, readInvitation } from "./invitation";

import {
  ACTION_RATE_LIMITS,
  checkActionRateLimit,
  formatActionRateLimitMessage
} from "@/lib/action-rate-limit";
import { deriveDisplayName } from "@/lib/auth/profile";
import { requiresMfaVerification } from "@/lib/auth/mfa";
import { buildAdminLoginPath, withAuthNext } from "@/lib/auth/redirects";
import { getOrganizationQueryKeyById } from "@/lib/auth/admin";
import { recordOrganizationAuditEvent } from "@/lib/domain/organization-audit";
import { acceptOrganizationInvite, InviteAcceptanceError } from "@/lib/domain/organization-workflow";
import { normalizeEmail, withOrgQuery } from "@/lib/org";

function buildInvitePath(token: string, error?: string) {
  const basePath = `/invite/${token}`;
  if (!error) return basePath;
  return `${basePath}?error=${encodeURIComponent(error)}`;
}

export async function acceptInviteAction(formData: FormData) {
  const parsed = invitationToken.safeParse(formData.get("token"));
  if (!parsed.success) redirect("/invite/invalida");
  const token = parsed.data;
  const rateLimit = await checkActionRateLimit({
    scope: "organization-admin-invite:accept",
    organizationId: token,
    ...ACTION_RATE_LIMITS.acceptInvite
  });

  if (!rateLimit.allowed) {
    redirect(buildInvitePath(token, formatActionRateLimitMessage(rateLimit)));
  }

  const result = await readInvitation(token);
  if (!result.ok) redirect(buildInvitePath(token, result.message));
  const { supabase, privilegedSupabase, invite } = result;

  const {
    data: { user }
  } = await supabase.auth.getUser();

  const path = buildInvitePath(token);
  if (!user?.id) redirect(buildAdminLoginPath(path));
  const invitedEmail = normalizeEmail(invite.email);
  if (!user.email || normalizeEmail(user.email) !== invitedEmail) redirect(path);
  if (await requiresMfaVerification(supabase, user)) redirect(withAuthNext("/admin/security", path));

  const { error: ensureAdminError } = await privilegedSupabase.from("admins").upsert(
    {
      id: user.id,
      display_name: deriveDisplayName(user.email, (user.user_metadata ?? undefined) as Record<string, unknown> | undefined)
    },
    { onConflict: "id", ignoreDuplicates: true }
  );

  if (ensureAdminError) {
    redirect(buildInvitePath(token, "No pudimos preparar tu cuenta. Volvé a intentar."));
  }

  try {
    await acceptOrganizationInvite({
      supabase: privilegedSupabase,
      inviteId: invite.id,
      organizationId: invite.organization_id,
      inviteToken: token,
      userId: user.id
    });
  } catch (error) {
    const failure = error instanceof InviteAcceptanceError ? error : null;
    if (failure?.invitePending) redirect(buildInvitePath(token, failure.message));
    const message = failure?.message ?? "No pudimos confirmar el acceso. Revisá tus grupos y, si el grupo no aparece, volvé a abrir la invitación.";
    redirect(`/admin?view=groups&error=${encodeURIComponent(message)}`);
  }

  await recordOrganizationAuditEvent({
    organizationId: invite.organization_id,
    eventType: "organization.admin_invite.accepted",
    actorAdminId: user.id,
    actorEmail: user.email,
    targetAdminId: user.id,
    targetEmail: user.email,
    entityType: "organization_invite",
    entityId: invite.id
  });

  const organizationQueryKey = await getOrganizationQueryKeyById(invite.organization_id);
  redirect(withOrgQuery("/admin", organizationQueryKey));
}
