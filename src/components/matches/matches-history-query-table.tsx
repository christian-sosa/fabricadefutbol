"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { seasonYear, selectedSeasonOption } from "@/components/groups/season-filter-links";
import { MatchHistoryToolbar } from "@/components/matches/match-history-toolbar";
import { MatchStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { MatchDateTime } from "@/components/matches/match-date-time";
import { buildMatchHistoryHref, isMatchId, parseMatchHistoryPage } from "@/lib/match-history-navigation";
import { useOrganizationMatchesQuery } from "@/lib/query/hooks";
import type { OrganizationMatchesResponse, OrganizationSeasonOption } from "@/lib/query/types";
import { QueryFeedback } from "@/components/ui/query-feedback";
import { resolveMatchTeamLabels } from "@/lib/team-labels";

type MatchesHistoryQueryTableProps = {
  organizationId: string | null;
  organizationSlug?: string | null;
  initialPage?: number;
  pageSize?: number;
  initialData?: OrganizationMatchesResponse;
  season?: string;
  seasons?: OrganizationSeasonOption[];
};

export function MatchesHistoryQueryTable(params: MatchesHistoryQueryTableProps) {
  const { organizationId, organizationSlug, initialData } = params;
  const pageSize = params.pageSize ?? 10;
  const season = params.season ?? "current";
  const seasons = params.seasons ?? [];
  const selected = selectedSeasonOption(seasons, season);
  const seasonId = selected?.id;
  const previous = selected?.status === "active" ? seasons.find((item) => item.status === "closed") : null;
  const searchParams = useSearchParams();
  const page = parseMatchHistoryPage(searchParams.get("page"));
  const initialPage = params.initialPage ?? initialData?.pagination.page ?? 1;

  const summary = useRef<HTMLParagraphElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const focusPage = useRef<number | null>(null);
  const { data, isFetching, isError, refetch } = useOrganizationMatchesQuery({
    organizationId,
    page,
    pageSize,
    season: season === "current" && isMatchId(seasonId) ? seasonId : season,
    initialData: page === initialPage && initialData?.organizationId === organizationId ? initialData : undefined
  });

  // A previous page can be present as placeholder data while the requested page loads.
  const current = data?.pagination.page === page ? data : undefined;
  const matches = current?.matches ?? [];
  const pagination = current?.pagination;
  const paginated = (pagination?.totalPages ?? 0) > 1 || page > 1;
  useEffect(() => {
    if (isFetching || (!current && !isError)) return;
    const saved = window.history.state?.matchHistoryPosition;
    if (saved?.page === page && Number.isFinite(saved.top)) {
      // Native restoration can run before the list has regained its full height.
      focusPage.current = null;
      window.history.replaceState({ ...window.history.state, matchHistoryPosition: null }, "");
      if (!isError) window.scrollTo({ top: saved.top, behavior: "instant" });
      return;
    }
    if (focusPage.current !== page) return;
    focusPage.current = null;
    if (isError) {
      feedback.current?.querySelector("button")?.focus({ preventScroll: true });
      feedback.current?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    summary.current?.focus({ preventScroll: true });
    summary.current?.scrollIntoView?.({ block: "start" });
  }, [page, isFetching, current, isError]);

  const outsideRange = Boolean(pagination && page > Math.max(1, pagination.totalPages));
  function rememberPosition() {
    window.history.replaceState({
      ...window.history.state,
      matchHistoryPosition: { page, top: window.scrollY }
    }, "");
  }

  const goToPage = (nextPage: number) => {
    rememberPosition();
    focusPage.current = nextPage;
    const search = new URLSearchParams(searchParams.toString());
    if (nextPage === 1) search.delete("page");
    else search.set("page", String(nextPage));
    const query = search.toString();
    window.history.pushState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  };
  const detailHref = (matchId: string) => buildMatchHistoryHref({
    matchId, organizationSlug, season, page
  });

  return (
    <>
      {organizationSlug && params.seasons ? (
        <MatchHistoryToolbar
          organizationSlug={organizationSlug}
          page={page}
          season={season}
          seasons={seasons}
          matchCount={pagination?.totalCount}
          includesCancelled={(pagination?.totalCount ?? 0) > matches.length || matches.some((match) => match.status === "cancelled")}
        />
      ) : null}
      <Card className="overflow-hidden p-0">
        <p ref={summary} tabIndex={-1} aria-live="polite" aria-atomic="true"
          className={paginated ? "scroll-mt-24 lg:scroll-mt-48 border-b border-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 focus-visible:outline-offset-[-2px]" : "sr-only"}>
          {pagination
            ? outsideRange
              ? `Página ${page} · ${pagination.totalCount} partidos`
              : `Página ${pagination.page} de ${Math.max(1, pagination.totalPages)} · ${pagination.totalCount} partidos`
            : `Página ${page}`}
        </p>
        <div ref={feedback} className="scroll-mt-24 lg:scroll-mt-48">
          <QueryFeedback error={isError} fetching={isFetching} hasData={Boolean(matches.length)} onRetry={() => {
            focusPage.current = page;
            return refetch();
          }} />
        </div>

        <div className="divide-y divide-border md:hidden">
          {matches.map((match) => {
            const teamLabels = resolveMatchTeamLabels(match);
            const hasResult = match.scoreA !== null && match.scoreB !== null;
            return (
              <article className="relative min-w-0 px-3 pt-3 hover:bg-slate-800/40" key={match.id}>
                <div className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-slate-400">
                  <MatchDateTime value={match.scheduledAt} />
                  <span aria-hidden="true">·</span>
                  <span>{match.modality}</span>
                  {match.status !== "finished" ? <MatchStatusBadge status={match.status} /> : <span className="sr-only">Finalizado</span>}
                </div>
                <div aria-label={hasResult ? `${teamLabels.teamA} ${match.scoreA}, ${teamLabels.teamB} ${match.scoreB}` : `${teamLabels.teamA} contra ${teamLabels.teamB}`} className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 text-center" role="group">
                  <p className="break-words text-sm font-semibold text-slate-100">{teamLabels.teamA}</p>
                  <p className="whitespace-nowrap text-xl font-black tabular-nums text-slate-100">{hasResult ? `${match.scoreA} – ${match.scoreB}` : <span className="text-sm font-medium text-slate-400">vs.</span>}</p>
                  <p className="break-words text-sm font-semibold text-slate-100">{teamLabels.teamB}</p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">{match.mvpDisplayName ? <p className="break-words text-xs text-amber-200">Figura: {match.mvpDisplayName}</p> : null}</div>
                  <Link
                    className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-accent after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent"
                    href={detailHref(match.id)}
                    onNavigate={rememberPosition}
                  >
                    Ver detalle
                  </Link>
                </div>
              </article>
            );
          })}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <Table>
            <THead>
              <tr>
                <TH>Fecha</TH>
                <TH>Modalidad</TH>
                <TH>Resultado</TH>
                <TH>Figura</TH>
                <TH>Estado</TH>
                <TH></TH>
              </tr>
            </THead>
            <TBody>
              {matches.map((match) => {
                const teamLabels = resolveMatchTeamLabels(match);
                return (
                  <tr className="transition-colors hover:bg-slate-800/70" key={match.id}>
                    <TD><MatchDateTime value={match.scheduledAt} /></TD>
                    <TD>{match.modality}</TD>
                    <TD><span className="font-medium text-slate-100">{teamLabels.teamA} <strong className="whitespace-nowrap px-1 tabular-nums">{match.scoreA !== null && match.scoreB !== null ? `${match.scoreA} – ${match.scoreB}` : "vs."}</strong> {teamLabels.teamB}</span></TD>
                    <TD>{match.mvpDisplayName ?? "-"}</TD>
                    <TD>
                      <MatchStatusBadge status={match.status} />
                    </TD>
                    <TD>
                      <Link
                        className="font-semibold text-emerald-300 hover:underline"
                        href={detailHref(match.id)}
                        onNavigate={rememberPosition}
                      >
                        Ver detalle
                      </Link>
                    </TD>
                  </tr>
                );
              })}
            </TBody>
          </Table>
        </div>

        {!matches.length && !isError ? (
          <div className="px-4 py-8 text-center text-sm text-slate-300">
            <p>
              {isFetching ? "Cargando historial..." : outsideRange ? "No hay partidos en esta página."
                : selected ? `No hay partidos en ${seasonYear(selected)}.` : "No hay partidos para este grupo."}
            </p>
            {!isFetching && !outsideRange && previous ? (
              <Link
                className="mt-1 inline-flex min-h-11 items-center font-semibold text-accent hover:underline"
                href={buildMatchHistoryHref({ organizationSlug, season: previous.id })}
              >
                Ver partidos de {seasonYear(previous)}
              </Link>
            ) : null}
          </div>
        ) : null}

        {paginated ? (
          <nav aria-label="Páginas del historial" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 p-3">
            {outsideRange ? <Button disabled={isFetching} onClick={() => goToPage(1)} type="button" variant="secondary">Volver al inicio del historial</Button> : null}
            <Button
              disabled={page <= 1 || isFetching}
              onClick={() => goToPage(Math.max(1, page - 1))}
              type="button"
              variant="ghost"
            >
              Anterior
            </Button>
            <span aria-hidden="true" className="text-sm tabular-nums text-slate-300">{page}{pagination && !outsideRange ? ` / ${pagination.totalPages}` : ""}</span>
            <Button
              disabled={!pagination?.hasNextPage || isFetching}
              onClick={() => goToPage(page + 1)}
              type="button"
              variant="ghost"
            >
              Siguiente
            </Button>
          </nav>
        ) : null}
      </Card>
    </>
  );
}
