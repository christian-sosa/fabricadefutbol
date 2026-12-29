import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardDescription } from "@/components/ui/card";
import { buildAdminLoginPath, resolveSafeNextPath, withAuthNext } from "@/lib/auth/redirects";

type ConfirmEmailPageProps = {
  searchParams: Promise<{
    token_hash?: string;
    code?: string;
    type?: string;
    next?: string;
  }>;
};

export default async function ConfirmEmailPage({ searchParams }: ConfirmEmailPageProps) {
  const resolvedSearchParams = await searchParams;
  const tokenHash = typeof resolvedSearchParams.token_hash === "string" ? resolvedSearchParams.token_hash.trim() : "";
  const code = typeof resolvedSearchParams.code === "string" ? resolvedSearchParams.code.trim() : "";
  const type = typeof resolvedSearchParams.type === "string" ? resolvedSearchParams.type.trim() : "email";
  const nextPath = resolveSafeNextPath(resolvedSearchParams.next, "/admin/login");
  const recovery = type === "recovery";

  if (!tokenHash && !code) {
    return (
      <div className="py-6">
        <Card className="border-danger/40 bg-danger/10">
          <h1 className="text-2xl font-bold text-slate-100">Enlace incompleto</h1>
          <CardDescription className="mt-1">
            Abrí el enlace completo desde el correo o solicitá uno nuevo.
          </CardDescription>
          <div className="mt-4">
            <Link
              className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 underline"
              href={recovery ? withAuthNext("/admin/forgot-password", nextPath) : buildAdminLoginPath(nextPath)}
            >
              {recovery ? "Solicitar otro enlace" : "Volver a ingresar"}
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="py-6">
      <Card>
        <h1 className="text-2xl font-bold text-slate-100">{recovery ? "Recuperar contraseña" : "Confirmar cuenta"}</h1>
        <CardDescription className="mt-2">
          {recovery ? "Confirmá el enlace para elegir una nueva contraseña." : "Confirmá tu email para continuar con tu cuenta."}
        </CardDescription>

        <form action="/auth/confirm" className="mt-4">
          {tokenHash ? <input name="token_hash" type="hidden" value={tokenHash} /> : <input name="code" type="hidden" value={code} />}
          <input name="type" type="hidden" value={type} />
          <input name="next" type="hidden" value={nextPath} />
          <Button type="submit">Confirmar y continuar</Button>
        </form>

        {!recovery ? (
          <Link className="mt-3 inline-flex min-h-11 items-center text-sm text-emerald-300 underline" href={buildAdminLoginPath(nextPath)}>
            Ya confirmé mi cuenta. Ingresar
          </Link>
        ) : null}
      </Card>
    </div>
  );
}
