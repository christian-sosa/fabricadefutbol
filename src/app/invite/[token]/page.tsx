import Link from "next/link";
import { redirect } from "next/navigation";

import { acceptInviteAction } from "@/app/invite/[token]/actions";
import { Button } from "@/components/ui/button";
import { Card, CardDescription } from "@/components/ui/card";
import { buildAdminLoginPath, withAuthNext } from "@/lib/auth/redirects";
import { requiresMfaVerification } from "@/lib/auth/mfa";
import { normalizeEmail } from "@/lib/org";
import { readInvitation } from "./invitation";
import { switchInviteAccountAction } from "./switch-account";

const card = "mx-auto my-6 max-w-xl space-y-4 [overflow-wrap:anywhere]";
const title = "text-2xl font-bold text-slate-100";
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 underline";

export default async function InviteByLinkPage({
  params,
  searchParams
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string; switch?: string }>;
}) {
  const { token } = await params;
  const result = await readInvitation(token);
  if (!result.ok) {
    return (
      <Card className={card}>
        <h1 className={title}>{result.title}</h1>
        <CardDescription>{result.message}</CardDescription>
        <Link className={link} href="/admin">Ir a mis grupos</Link>
      </Card>
    );
  }

  const { supabase, invite, organization } = result;
  const path = `/invite/${token}`;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) redirect(buildAdminLoginPath(path));

  const query = await searchParams;
  if (!user.email || normalizeEmail(user.email) !== normalizeEmail(invite.email)) {
    const confirming = query.switch === "confirm" || query.switch === "retry";
    return (
      <Card className={card}>
        <h1 className={title}>{confirming ? "Cambiar de cuenta" : "El email no coincide"}</h1>
        <CardDescription>
          {user.email ? <>Ingresaste con <strong>{user.email}</strong>. </> : null}
          Para aceptar esta invitación, ingresá con la cuenta que la recibió.
        </CardDescription>
        {confirming ? (
          <>
            <CardDescription>Se cerrará la sesión solo en este navegador. Después de ingresar vas a volver a la invitación.</CardDescription>
            {query.switch === "retry" ? (
              <p className="text-sm text-danger" role="alert">No pudimos cerrar la sesión. Volvé a intentar.</p>
            ) : null}
            <form action={switchInviteAccountAction}>
              <input name="token" type="hidden" value={token} />
              <input name="accountId" type="hidden" value={user.id} />
              <Button type="submit">Cerrar sesión e ingresar con otra cuenta</Button>
            </form>
          </>
        ) : (
          <Link className={link} href={`${path}?switch=confirm`}>Cambiar de cuenta</Link>
        )}
        <div><Link className={link} href="/admin">Seguir con mi cuenta actual</Link></div>
      </Card>
    );
  }

  if (await requiresMfaVerification(supabase, user)) redirect(withAuthNext("/admin/security", path));

  return (
    <Card className={card}>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">Invitación de administrador</p>
      <h1 className={title}>Aceptar acceso a {organization.name}</h1>
      <CardDescription>
        Vas a entrar como administrador con <strong>{user.email}</strong>. Al aceptar vas a poder gestionar jugadores,
        partidos, resultados e invitaciones de este grupo.
      </CardDescription>
      {query.error ? <p className="text-sm font-semibold text-danger" role="alert">{query.error}</p> : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        <form action={acceptInviteAction}>
          <input name="token" type="hidden" value={token} />
          <Button type="submit">Aceptar invitación</Button>
        </form>
        <Link className={link} href="/admin">Ahora no</Link>
      </div>
    </Card>
  );
}
