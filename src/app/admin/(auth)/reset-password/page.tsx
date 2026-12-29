import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Card, CardDescription } from "@/components/ui/card";
import { resolveSafeNextPath, withAuthNext } from "@/lib/auth/redirects";
import { ResetForm } from "./reset-form";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const nextPath = resolveSafeNextPath((await searchParams).next);
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(withAuthNext("/admin/forgot-password?error=expired", nextPath));
  return <Card className="mx-auto my-6 max-w-md">
    <h1 className="text-2xl font-bold text-slate-100">Elegí una nueva contraseña</h1>
    <CardDescription className="mt-2">Usá al menos 8 caracteres. Después vas a ingresar nuevamente.</CardDescription>
    <ResetForm nextPath={nextPath} />
    <Link className="mt-3 inline-flex min-h-11 items-center text-sm text-emerald-300 underline" href={withAuthNext("/admin/forgot-password", nextPath)}>Solicitar otro enlace</Link>
  </Card>;
}
