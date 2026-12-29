import Link from "next/link";
import { Card, CardDescription } from "@/components/ui/card";
import { buildAdminLoginPath, resolveSafeNextPath } from "@/lib/auth/redirects";
import { RecoveryForm } from "./recovery-form";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  const nextPath = resolveSafeNextPath(next);
  return <Card className="mx-auto my-6 max-w-md">
    <h1 className="text-2xl font-bold text-slate-100">Recuperar contraseña</h1>
    <CardDescription className="mt-2">Te enviamos un enlace para elegir una nueva contraseña. Abrilo en este mismo navegador.</CardDescription>
    {error ? <p role="alert" className="mt-3 text-sm text-danger">El enlace venció o ya fue usado. Solicitá uno nuevo.</p> : null}
    <RecoveryForm nextPath={nextPath} />
    <Link href={buildAdminLoginPath(nextPath)} className="mt-3 inline-flex min-h-11 items-center text-sm text-emerald-300 underline">Volver a ingresar</Link>
  </Card>;
}
