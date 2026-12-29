import { NextResponse, type NextRequest } from "next/server";

import { buildAdminLoginPath, resolveSafeNextPath } from "@/lib/auth/redirects";
import { requiresMfaVerification } from "@/lib/auth/mfa";
import { createSupabaseMiddlewareClient } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  // Las acciones validan sesión y permisos por separado. Nunca reenviar un POST al login.
  if (request.method !== "GET" || pathname === "/admin/forgot-password" || pathname === "/admin/reset-password") {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  const supabase = createSupabaseMiddlewareClient(request, response);
  const { data: { user } } = await supabase.auth.getUser();
  function redirectTo(path: string) {
    const redirect = NextResponse.redirect(new URL(path, request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  if (pathname === "/admin/login") {
    if (!user) return response;
    const next = resolveSafeNextPath(searchParams.get("next"));
    return redirectTo(next.split(/[?#]/)[0] === pathname ? "/admin" : next);
  }

  const params = new URLSearchParams();
  for (const key of ["org", "view", "modality", "repeat", "page"]) {
    const value = searchParams.get(key);
    if (value) params.set(key, value);
  }
  const groups = searchParams.getAll("org");
  const destination = groups.length > 1 || (groups.length === 1 && !groups[0].trim())
    ? "/admin?view=groups"
    : pathname + (params.size ? "?" + params.toString() : "");
  if (!user) return redirectTo(buildAdminLoginPath(destination));
  if (pathname !== "/admin/security" && await requiresMfaVerification(supabase, user)) {
    return redirectTo(`/admin/security?next=${encodeURIComponent(destination)}`);
  }

  // La página debe ver la sesión que el proveedor acaba de renovar.
  if (!response.cookies.getAll().length) return response;
  const refreshed = NextResponse.next({ request: { headers: request.headers } });
  for (const cookie of response.cookies.getAll()) refreshed.cookies.set(cookie);
  return refreshed;
}

export const config = { matcher: ["/admin/:path*"] };
