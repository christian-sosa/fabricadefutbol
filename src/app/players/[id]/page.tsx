import { ActivePublicGroup } from "@/components/groups/active-public-group";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buildSeasonHref, isUnavailableSeason, selectedSeasonOption, UnavailableSeason } from "@/components/groups/season-filter-links";
import { SeasonYearRefresh } from "@/components/groups/season-closing-countdown";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { parseMatchHistorySeason } from "@/lib/match-history-navigation";
import { getOrganizationSeasons, getPlayerDetails } from "@/lib/queries/public";
import { formatDateTime, formatPercent, formatRendimiento, formatRendimientoDelta } from "@/lib/utils";
import { buildPublicMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ org?: string; season?: string }>;
}): Promise<Metadata> {
  try {
    const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
    const details = await getPlayerDetails(id, resolvedSearchParams.org, parseMatchHistorySeason(resolvedSearchParams.season));
    if (!details) return { title: "Jugador no encontrado" };
    const title = details.player.full_name;
    const description = `Estadísticas y partidos de ${details.player.full_name} en Fábrica de Fútbol.`;
    return buildPublicMetadata({
      title,
      description,
      path: `/players/${id}`
    });
  } catch {
    return { title: "Jugador" };
  }
}

export default async function PlayerDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ org?: string; season?: string }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const season = parseMatchHistorySeason(resolvedSearchParams.season);
  const details = await getPlayerDetails(id, resolvedSearchParams.org, season);
  if (!details) notFound();
  const groupKey = details.organization?.slug ?? resolvedSearchParams.org ?? details.player.organization_id;
  const seasons = await getOrganizationSeasons(details.player.organization_id);
  const group = <ActivePublicGroup slug={groupKey} name={details.organization?.name} />;
  if (isUnavailableSeason(seasons, season)) {
    return <>{group}<UnavailableSeason basePath="/ranking" organizationSlug={groupKey} /></>;
  }
  const period = season === "all" ? "Histórico" : selectedSeasonOption(seasons, season)?.label;
  const rankingPath = buildSeasonHref("/ranking", groupKey, season);

  return (
    <div className="space-y-4">
      {group}
      {season === "current" ? <SeasonYearRefresh initialNow={new Date().toISOString()} /> : null}
      <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline" href={`${rankingPath}&player=${encodeURIComponent(details.player.id)}`}>
        Volver al ranking
      </Link>

      <Card>
        <div className="flex min-w-0 items-center gap-4">
          <PlayerAvatar className="h-16 w-16" hasPhoto={Boolean(details.player.photo_path)} name={details.player.full_name} photoUpdatedAt={details.player.photo_updated_at} playerId={details.player.id} size="lg" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {details.organization ? <CardDescription>{details.organization.name}</CardDescription> : null}
            <h1 className="text-xl font-bold">{details.player.full_name}</h1>
            <p className="mt-1 text-sm text-slate-300">{period}</p>
            {details.playerStats ? <p className="font-bold text-emerald-300">{formatRendimiento(details.playerStats.currentRating)} puntos</p> : null}
          </div>
        </div>
      </Card>

      {details.playerStats ? (
        <Card>
          <CardTitle>Estadísticas</CardTitle>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <p>PJ: {details.playerStats.matchesPlayed}</p>
            <p>PG: {details.playerStats.wins}</p>
            <p>PE: {details.playerStats.draws}</p>
            <p>PP: {details.playerStats.losses}</p>
            <p>Efectividad: {formatPercent(details.playerStats.winRate)}</p>
            <p>Racha: {details.playerStats.streak}</p>
            <p>Goles: {details.playerStats.goals}</p>
            <p>Asistencias: {details.playerStats.assists}</p>
            <p>Figuras: {details.playerStats.mvpCount ?? 0}</p>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardTitle>Historial de rendimiento global</CardTitle>
        <CardDescription>Últimos movimientos de todas las temporadas.</CardDescription>
        <div className="mt-3 space-y-2">
          {details.ratingHistory.length ? (
            details.ratingHistory.map((item) => (
              <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm" key={item.id}>
                <p className="text-slate-300">{formatDateTime(item.created_at)}</p>
                <p className="font-medium text-slate-100">
                  {formatRendimiento(item.rating_before)} -&gt; {formatRendimiento(item.rating_after)} (
                  {formatRendimientoDelta(item.delta)})
                </p>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-400">Sin historial todavía.</p>
          )}
        </div>
      </Card>
    </div>
  );
}
