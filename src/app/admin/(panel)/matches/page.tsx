import Link from "next/link";

import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { MatchStatusBadge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getAdminMatchListActions } from "@/lib/admin-match-actions";
import { parseMatchHistoryPage } from "@/lib/match-history-navigation";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { formatMatchDateTime } from "@/lib/match-datetime";
import { withOrgQuery } from "@/lib/org";
import { getAdminMatchesPage } from "@/lib/queries/admin";

export default async function AdminMatchesPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; view?: string; success?: string; savedMatch?: string; page?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { admin, selectedOrganization } = await requireAdminOrganization(resolvedSearchParams.org);
  const [writeAccess, data] = await Promise.all([
    getOrganizationWriteAccess(admin, selectedOrganization.id),
    getAdminMatchesPage(selectedOrganization.id, parseMatchHistoryPage(resolvedSearchParams.page),
      resolvedSearchParams.success ? resolvedSearchParams.savedMatch : undefined)
  ]);
  const { matches, pendingResult: pendingResultMatch, nextMatch: nextConfirmedMatch, repeatMatch, page, pages, savedId } = data;
  const createHref = withOrgQuery("/admin/matches/new", selectedOrganization.slug);
  const repeatHref = (id: string) => withOrgQuery(`/admin/matches/new?repeat=${id}`, selectedOrganization.slug);
  const pageHref = (number: number) => withOrgQuery(`/admin/matches?view=edit&page=${number}`, selectedOrganization.slug) + "#partidos-cargados";
  const pendingResultHref = pendingResultMatch
    ? withOrgQuery(`/admin/matches/${pendingResultMatch.id}/result`, selectedOrganization.slug)
    : null;
  const showLoadedMatches = matches.length > 0 || resolvedSearchParams.view === "edit";

  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} />

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle>Partidos</CardTitle>
            <CardDescription className="mt-1">
              Armá equipos, compartí la próxima fecha y cargá resultados.
            </CardDescription>
          </div>
          {writeAccess.canWrite ? (
            <div className="flex flex-wrap gap-2">
              <Link
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground transition hover:brightness-110"
                href={createHref}
              >
                Crear partido
              </Link>
              {repeatMatch && !savedId ? (
                <Link className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-100" href={repeatHref(repeatMatch.id)}>
                  Repetir último partido
                </Link>
              ) : null}
              {pendingResultHref && pendingResultMatch ? (
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-emerald-400/50 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/15"
                  href={pendingResultHref}
                >
                  Cargar resultado pendiente
                </Link>
              ) : null}
              {matches.length ? (
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-100 transition hover:border-emerald-400/60 hover:text-emerald-300"
                  href="#partidos-cargados"
                >
                  Editar existentes
                </Link>
              ) : null}
            </div>
          ) : (
            <span className="w-fit rounded-md border border-slate-700 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Solo lectura
            </span>
          )}
        </div>

        {pendingResultMatch ? (
          <div className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-sm text-emerald-100">
            <span className="font-semibold">Fecha pasada con resultado pendiente:</span>{" "}
            {formatMatchDateTime(pendingResultMatch.scheduled_at)} - {pendingResultMatch.modality}
          </div>
        ) : null}

        {nextConfirmedMatch ? <p className="mt-4 rounded-xl border border-slate-700 p-3 text-sm text-slate-300"><span className="font-semibold">Próximo partido confirmado:</span> {formatMatchDateTime(nextConfirmedMatch.scheduled_at)}. <Link className="font-semibold text-emerald-300 underline" href={withOrgQuery(`/admin/matches/${nextConfirmedMatch.id}`, selectedOrganization.slug)}>Ver equipos</Link></p> : null}

        {resolvedSearchParams.success ? (
          <div className="mt-4 rounded-md border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-100" role="status">
            <p>{resolvedSearchParams.success}</p>
            {savedId ? (
              <div className="mt-1 flex flex-wrap gap-x-5">
                <Link className="inline-flex min-h-11 items-center underline" href={withOrgQuery(`/matches/${savedId}`, selectedOrganization.slug)}>Ver resultado</Link>
                <Link className="inline-flex min-h-11 items-center underline" href={withOrgQuery("/ranking", selectedOrganization.slug)}>Ver ranking</Link>
                {writeAccess.canWrite ? <Link className="inline-flex min-h-11 items-center underline" href={repeatHref(savedId)}>Repetir este partido</Link> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>

      <section aria-label="Resumen de partidos" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card className="p-3">
          <CardDescription>Borradores</CardDescription>
          <CardTitle className="mt-1 text-xl">{data.draftsCount}</CardTitle>
        </Card>
        <Card className="p-3">
          <CardDescription>Confirmados</CardDescription>
          <CardTitle className="mt-1 text-xl">{data.confirmedCount}</CardTitle>
        </Card>
        <Card className="p-3">
          <CardDescription>Finalizados</CardDescription>
          <CardTitle className="mt-1 text-xl">{data.finishedCount}</CardTitle>
        </Card>
        <Card className="p-3">
          <CardDescription>Cancelados</CardDescription>
          <CardTitle className="mt-1 text-xl">{data.cancelledCount}</CardTitle>
        </Card>
      </section>

      {showLoadedMatches ? (
        <Card>
          <CardTitle className="scroll-mt-24" id="partidos-cargados">Partidos cargados</CardTitle>
          <CardDescription>
            Elegí un partido para ver los equipos o hacer cambios.
          </CardDescription>

          <div className="mt-4 space-y-3">
            {matches.length ? (
              matches.map((match) => {
                const editHref = withOrgQuery(`/admin/matches/${match.id}`, selectedOrganization.slug);
                const resultHref = withOrgQuery(`/admin/matches/${match.id}/result`, selectedOrganization.slug);
                const { canCorrectResult, canLoadResult } = getAdminMatchListActions(match.status);

                return (
                  <div
                    className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 md:flex-row md:items-center md:justify-between"
                    key={match.id}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-100">
                        {formatMatchDateTime(match.scheduled_at)} - {match.modality}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {match.location?.trim() ? match.location : "Sin ubicación cargada"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <MatchStatusBadge status={match.status} />
                      {writeAccess.canWrite ? (
                        <>
                          {canLoadResult ? (
                            <Link
                              className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground transition hover:brightness-110"
                              href={resultHref}
                            >
                              Cargar resultado
                            </Link>
                          ) : null}
                          {canCorrectResult ? (
                            <Link
                              className="inline-flex min-h-11 items-center justify-center rounded-md border border-emerald-400/50 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/15"
                              href={resultHref}
                            >
                              Corregir resultado
                            </Link>
                          ) : null}
                          <Link
                            className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-100 transition hover:border-emerald-400/60 hover:text-emerald-300"
                            href={editHref}
                          >
                            Editar
                          </Link>
                        </>
                      ) : (
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Solo lectura
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-slate-400">Todavía no hay partidos cargados para este grupo.</p>
            )}
          </div>
          {pages > 1 ? (
            <nav aria-label="Páginas de partidos" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              {page > 1 ? <Link className="inline-flex min-h-11 items-center text-emerald-300" href={pageHref(page - 1)}>← Anterior</Link> : null}
              <span className="text-slate-300">Página {page} de {pages}</span>
              {page < pages ? <Link className="inline-flex min-h-11 items-center text-emerald-300" href={pageHref(page + 1)}>Siguiente →</Link> : null}
            </nav>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
