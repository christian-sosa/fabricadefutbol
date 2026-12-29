"use server";

import { redirect } from "next/navigation";
import { buildAdminLoginPath } from "@/lib/auth/redirects";
import { normalizeEmail } from "@/lib/org";
import { invitationToken, readInvitation } from "./invitation";

export async function switchInviteAccountAction(formData: FormData) {
  const token = invitationToken.safeParse(formData.get("token"));
  if (!token.success) redirect("/admin");
  const path = `/invite/${token.data}`;
  const result = await readInvitation(token.data);
  if (!result.ok) redirect(path);
  const { supabase, invite } = result;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(buildAdminLoginPath(path));
  // Otra pestaña puede haber cambiado de cuenta desde que se mostró la confirmación.
  if (user.id !== formData.get("accountId") || normalizeEmail(user.email ?? "") === normalizeEmail(invite.email)) {
    redirect(path);
  }
  const { error } = await supabase.auth.signOut({ scope: "local" }).catch(() => ({ error: true }));
  if (error) redirect(`${path}?switch=retry`);
  redirect(buildAdminLoginPath(path));
}
