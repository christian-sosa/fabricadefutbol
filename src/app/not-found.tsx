import Link from "next/link";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-lg py-12 text-center sm:py-20">
      <p className="text-sm font-semibold text-emerald-300">Error 404</p>
      <h1 className="mt-2 text-3xl font-black text-white">No encontramos esta página</h1>
      <p className="mt-3 text-slate-300">
        El enlace puede estar incompleto o haber dejado de funcionar. Buscá tu grupo o pedile un enlace actualizado al organizador.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link className="inline-flex min-h-11 items-center rounded-xl bg-accent px-5 text-sm font-bold text-accent-foreground" href="/groups">
          Ir a Grupos
        </Link>
        <Link className="inline-flex min-h-11 items-center px-4 text-sm font-semibold text-emerald-300 underline" href="/">
          Volver al inicio
        </Link>
      </div>
    </section>
  );
}
