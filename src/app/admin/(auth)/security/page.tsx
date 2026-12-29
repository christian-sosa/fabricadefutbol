import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth/admin";
import { buildAdminLoginPath, resolveSafeNextPath } from "@/lib/auth/redirects";
import { SecurityForm } from "./security-form";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const admin = await getAdminSession();
  const next = resolveSafeNextPath((await searchParams).next, "");
  if (!admin) redirect(buildAdminLoginPath(next || "/admin/security"));
  if (!admin.requiresMfa && next && next.split(/[?#]/)[0] !== "/admin/security") redirect(next);
  return (
    <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Seguridad de la cuenta</h1>
        <p className="mt-2 text-sm text-slate-300">
          {admin.requiresMfa
            ? next.startsWith("/invite/")
              ? "Ingresá el código de tu aplicación autenticadora para volver a la invitación."
              : "Ingresá el código de tu aplicación autenticadora para continuar."
            : "Protegé tu cuenta con una aplicación autenticadora. Después de activarla, te pediremos su código al ingresar."}
        </p>
      </div>
      <SecurityForm nextPath={next || undefined} />
      <Link className="inline-flex min-h-11 items-center text-sm text-emerald-300 underline" href="/admin">Volver a mis grupos</Link>
    </section>
  );
}
