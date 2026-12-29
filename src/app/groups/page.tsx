import Link from "next/link";
import { ActivePublicGroup } from "@/components/groups/active-public-group";
import { GroupPicker } from "@/components/groups/group-picker";

import { GroupShareActions } from "@/components/groups/group-share-actions";
import { OrganizationImage } from "@/components/groups/organization-image";
import { PublicGroupGrowthCta } from "@/components/groups/public-group-growth-cta";
import { SeasonClosingCountdown } from "@/components/groups/season-closing-countdown";
import { buildSeasonHref, selectedSeasonOption } from "@/components/groups/season-filter-links";
import { OrganizationPublicNav } from "@/components/layout/organization-public-nav";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { MatchDateTime } from "@/components/matches/match-date-time";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { withShareTracking } from "@/lib/growth";
import { getSupabaseTargetEnv } from "@/lib/env";
import { buildMatchHistoryHref, parseMatchHistorySeason } from "@/lib/match-history-navigation";
import { getOrganizationImageUrl } from "@/lib/organization-images";
import { withOrgQuery } from "@/lib/org";
import { buildAbsolutePublicUrl, getPublicAppUrl } from "@/lib/public-url";
import { getHomeSummary, getOrganizationSeasons, getViewerAdminOrganizations, resolvePublicOrganization } from "@/lib/queries/public";
import { formatRendimiento } from "@/lib/utils";
import { buildPublicMetadata } from "@/lib/seo";

export const metadata = buildPublicMetadata({
  title: "Grupos de fútbol entre amigos",
  description:
    "Encontrá tu grupo de fútbol para consultar el ranking, los resultados y el próximo partido. Creá un grupo gratis y compartilo con tus amigos.",
  path: "/groups"
});

export default async function GroupsPage({ searchParams }: {
  searchParams: Promise<{ org?: string; season?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const selectedSeason = parseMatchHistorySeason(resolvedSearchParams.season);
  const [{ organizations, selectedOrganization }, viewerAdminOrganizations] = await Promise.all([
    resolvePublicOrganization(resolvedSearchParams.org),
    getViewerAdminOrganizations()
  ]);
  const [summary, seasons] = await Promise.all([
    getHomeSummary(selectedOrganization?.id ?? null),
    getOrganizationSeasons(selectedOrganization?.id ?? null)
  ]);
  const currentSeason = selectedSeasonOption(seasons, "current");
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  const productionRevision = process.env.VERCEL_ENV === "production" && commit && /^[a-f0-9]{40}$/.test(commit)
    && getSupabaseTargetEnv() === "production" && getPublicAppUrl() === "https://fabricadefutbol.com.ar"
    ? commit : undefined;
  const groupShareUrl = selectedOrganization
    ? buildAbsolutePublicUrl(withShareTracking(withOrgQuery("/groups", selectedOrganization.slug), "group"))
    : null;
  const rankingShareUrl = selectedOrganization && currentSeason && currentSeason.id !== "current"
    ? buildAbsolutePublicUrl(withShareTracking(buildSeasonHref("/ranking", selectedOrganization.slug, currentSeason.id), "ranking"))
    : null;
  const groupSwitcher = (
    <OrganizationSwitcher
      basePath="/groups"
      currentOrganizationSlug={selectedOrganization?.slug}
      label="Grupos públicos"
      organizations={organizations}
      pickerOnly={Boolean(selectedOrganization)}
      quickOrganizations={viewerAdminOrganizations}
    />
  );

  return (
    <div className="space-y-5" data-groups-revision={productionRevision}>
      {selectedOrganization ? (
        <>
          <ActivePublicGroup name={selectedOrganization.name} slug={selectedOrganization.slug} />
          <header className="space-y-4">
            <div className="flex items-center gap-4">
              <OrganizationImage
                alt={`Imagen de ${selectedOrganization.name}`}
                className="h-20 w-20 shrink-0 rounded-2xl sm:h-24 sm:w-24"
                priority
                src={getOrganizationImageUrl(selectedOrganization.id)}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Tu grupo</p>
                <h1 className="mt-1 break-words text-2xl font-black text-slate-100 sm:text-3xl">{selectedOrganization.name}</h1>
                <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
                  <div className="flex gap-1"><dt>jugadores</dt><dd className="order-first font-semibold text-slate-100">{summary.totalPlayers}</dd></div>
                  <div className="flex gap-1"><dt>partidos jugados</dt><dd className="order-first font-semibold text-slate-100">{summary.totalFinishedMatches}</dd></div>
                </dl>
              </div>
            </div>
            <details className="rounded-xl border border-slate-800 px-3" key={selectedOrganization.id}>
              <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-slate-300">Cambiar grupo</summary>
              <div className="pb-3 pt-1">{groupSwitcher}</div>
            </details>
            <OrganizationPublicNav className="lg:hidden" currentPath="/groups" organizationKey={selectedOrganization.slug} season={selectedSeason} />
          </header>

          <section className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Próximos partidos</CardTitle>
                <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline" href={withOrgQuery(`/upcoming${selectedSeason !== "current" ? `?season=${encodeURIComponent(selectedSeason)}` : ""}`, selectedOrganization.slug)}>Ver todos</Link>
              </div>
              <div className="mt-2 space-y-2">
                {summary.upcomingMatches.length ? summary.upcomingMatches.map((match) => (
                  <Link
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 px-3 py-3 transition hover:border-slate-600 hover:bg-slate-800"
                    href={buildMatchHistoryHref({ matchId: match.id, organizationSlug: selectedOrganization.slug, season: selectedSeason })}
                    key={match.id}
                  >
                    <span className="min-w-0">
                      <MatchDateTime className="block text-sm font-semibold text-slate-100" value={match.scheduled_at} />
                      <span className="mt-1 block text-xs text-slate-400">{match.modality} · Equipos confirmados</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-emerald-300">Ver partido</span>
                  </Link>
                )) : (
                  <div className="py-2">
                    <p className="text-sm text-slate-400">Todavía no hay un próximo partido confirmado.</p>
                    <Link className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline" href={buildMatchHistoryHref({ organizationSlug: selectedOrganization.slug, season: selectedSeason })}>Ver últimos resultados</Link>
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle>Ranking actual</CardTitle>
                  <CardDescription className="mt-1">Top 5 de la temporada actual.</CardDescription>
                </div>
                <Link className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-emerald-300 hover:underline" href={withOrgQuery("/ranking", selectedOrganization.slug)}>Ver ranking</Link>
              </div>
              <SeasonClosingCountdown initialNow={new Date().toISOString()} />
              <div className="mt-4 grid grid-cols-[minmax(0,1fr)_4rem_2rem] gap-3 text-xs text-slate-400 lg:pr-3" aria-hidden="true">
                <span>Jugador</span><span className="text-right">Puntos</span><span className="text-right">PJ</span>
              </div>
              <ol className="mt-1 divide-y divide-slate-800">
                {summary.topPlayers.map((player, index) => (
                  <li key={player.id}>
                    <Link aria-label={`Ver ranking de ${player.full_name}: ${formatRendimiento(player.current_rating)} puntos, ${player.matches_played === 1 ? "1 partido jugado" : `${player.matches_played} partidos jugados`}`} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_4rem_2rem] items-center gap-3 rounded-lg py-2 text-sm transition hover:bg-slate-800 lg:pr-3" href={`${withOrgQuery("/ranking", selectedOrganization.slug)}&player=${encodeURIComponent(player.id)}`}>
                      <span className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                        <span className="w-4 shrink-0 text-center text-xs text-slate-400">{index + 1}</span>
                        <PlayerAvatar className="max-h-7 max-w-7 min-[370px]:max-h-9 min-[370px]:max-w-9" hasPhoto={player.photo_path === undefined ? undefined : Boolean(player.photo_path)} name={player.full_name} photoUpdatedAt={player.photo_updated_at} playerId={player.id} size="sm" />
                        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{player.full_name}</span>
                      </span>
                      <span className="text-right font-semibold tabular-nums text-emerald-300">{formatRendimiento(player.current_rating)}</span>
                      <span className="text-right tabular-nums text-slate-300">{player.matches_played}</span>
                    </Link>
                  </li>
                ))}
              </ol>
              {!summary.topPlayers.length ? <p className="mt-3 text-sm text-slate-400">Todavía no hay jugadores activos cargados.</p> : null}
            </Card>
          </section>

          <GroupShareActions groupName={selectedOrganization.name} groupUrl={groupShareUrl ?? undefined} rankingUrl={rankingShareUrl ?? undefined} rankingPeriod={currentSeason?.label} source="groups_page" />
        </>
      ) : (
        <GroupPicker title="Grupos" basePath="/groups" unavailable={resolvedSearchParams.org != null}
          organizations={organizations} quickOrganizations={viewerAdminOrganizations} />
      )}
      <PublicGroupGrowthCta source="groups_page" />
    </div>
  );
}
