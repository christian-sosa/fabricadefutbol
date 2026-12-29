import type { EmailOtpType } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

import { buildAdminLoginPath, resolveSafeNextPath, withAuthNext } from "@/lib/auth/redirects";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const nextPath = resolveSafeNextPath(requestUrl.searchParams.get("next"), "/admin/login");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const code = requestUrl.searchParams.get("code");

  const recovery = type === "recovery";
  const successRedirect = new URL(recovery ? withAuthNext("/admin/reset-password", nextPath) : nextPath, request.nextUrl.origin);
  if (!recovery) successRedirect.searchParams.set("confirmed", "1");
  const failureRedirect = new URL(
    recovery ? withAuthNext("/admin/forgot-password?error=expired", nextPath) : buildAdminLoginPath(nextPath),
    request.nextUrl.origin
  );
  if (!recovery) {
    failureRedirect.searchParams.set("error", "No pudimos confirmar tu email. Volvé a abrir el enlace o solicitá uno nuevo.");
  }

  const supabase = await createSupabaseServerClient();

  if (tokenHash && type && ["signup", "invite", "magiclink", "recovery", "email_change", "email"].includes(type)) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type
    });

    if (!error) {
      return NextResponse.redirect(successRedirect);
    }

    console.error("[auth] No se pudo verificar el token del email", {
      message: error.message,
      name: error.name,
      status: "status" in error ? error.status : undefined,
      type
    });
    return NextResponse.redirect(failureRedirect);
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      return NextResponse.redirect(successRedirect);
    }

    console.error("[auth] No se pudo intercambiar el codigo de confirmacion", {
      message: error.message,
      name: error.name,
      status: "status" in error ? error.status : undefined
    });
    return NextResponse.redirect(failureRedirect);
  }

  return NextResponse.redirect(failureRedirect);
}
