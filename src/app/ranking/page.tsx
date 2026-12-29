import { GroupSeasonHeader } from "@/components/groups/group-season-header";
import { GroupPicker } from "@/components/groups/group-picker";
import { PublicGroupGrowthCta } from "@/components/groups/public-group-growth-cta";
import { isUnavailableSeason, UnavailableSeason } from "@/components/groups/season-filter-links";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { RankingTableQuery } from "@/components/ranking/ranking-table-query";
import { parseMatchHistorySeason } from "@/lib/match-history-navigation";
import { getPublicAppUrl } from "@/lib/public-url";
import {
  getOrganizationSeasons,
  getRankingWithMatchCount,
  getViewerAdminOrganizations,
  resolvePublicOrganization
} from "@/lib/queries/public";
import { buildPublicMetadata } from "@/lib/seo";

export const metadata = buildPublicMetadata({
  title: "Ranking de tu grupo de fútbol",
  description:
    "Consultá los puntos, partidos jugados y figuras de tu grupo de fútbol. Compará el ranking de la temporada actual con el historial del grupo.",
  path: "/ranking"
});

export default async function RankingPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; season?: string; player?: string }>;
}) {
  const { org, season, player } = await searchParams;
  const selectedSeason = parseMatchHistorySeason(season);
  const [{ organizations, selectedOrganization }, viewerAdminOrganizations] = await Promise.all([
    resolvePublicOrganization(org),
    getViewerAdminOrganizations()
  ]);
  if (!selectedOrganization) {
    return <GroupPicker title="Ranking" basePath="/ranking" unavailable={org != null}
      organizations={organizations} quickOrganizations={viewerAdminOrganizations} />;
  }
  const organizationId = selectedOrganization.id;
  const [{ players, matchCount }, seasons] = await Promise.all([
    getRankingWithMatchCount(organizationId, selectedSeason),
    getOrganizationSeasons(organizationId)
  ]);
  const highlightedPlayer = players.find((entry) => entry.playerId === player);
  const unavailable = isUnavailableSeason(seasons, selectedSeason);

  return (
    <div className="space-y-4">
      <GroupSeasonHeader page="/ranking" group={selectedOrganization} season={selectedSeason}>
        <OrganizationSwitcher
          pickerOnly
          basePath="/ranking"
          currentOrganizationSlug={selectedOrganization?.slug}
          label="Elegir grupo"
          organizations={organizations}
          quickOrganizations={viewerAdminOrganizations}
        />
      </GroupSeasonHeader>

      {unavailable ? (
        <UnavailableSeason basePath="/ranking" organizationSlug={selectedOrganization.slug} />
      ) : (
        <div className="space-y-1 sm:space-y-3">
          <RankingTableQuery
            key={`${organizationId}:${highlightedPlayer?.playerId ?? ""}`}
            highlightedPlayerId={highlightedPlayer?.playerId}
            initialPlayers={players}
            initialMatchCount={matchCount}
            organizationId={organizationId}
            season={selectedSeason}
            toolbar={{
              groupName: selectedOrganization.name,
              organizationSlug: selectedOrganization.slug,
              baseUrl: getPublicAppUrl(),
              seasons
            }}
          />
          <details className="text-sm text-slate-400">
            <summary className="flex min-h-11 cursor-pointer items-center">Cómo se ordena el ranking</summary>
            <p className="max-w-3xl pb-3">Primero se ordena por puntos de rendimiento. A igualdad de puntos, por más figuras en el período elegido. La figura del partido no suma puntos.</p>
          </details>
        </div>
      )}

      <PublicGroupGrowthCta source="ranking_page" />
    </div>
  );
}
