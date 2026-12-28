import { GroupSeasonHeader } from "@/components/groups/group-season-header";
import { PublicGroupGrowthCta } from "@/components/groups/public-group-growth-cta";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { RankingActionsRow } from "@/components/ranking/ranking-actions-row";
import { RankingTableQuery } from "@/components/ranking/ranking-table-query";
import { parseMatchHistorySeason } from "@/lib/match-history-navigation";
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
  searchParams: Promise<{ org?: string; season?: string }>;
}) {
  const { org, season } = await searchParams;
  const selectedSeason = parseMatchHistorySeason(season);
  const [{ organizations, selectedOrganization }, viewerAdminOrganizations] = await Promise.all([
    resolvePublicOrganization(org, { defaultContext: "ranking" }),
    getViewerAdminOrganizations()
  ]);
  const organizationId = selectedOrganization?.id ?? null;
  const [{ players, matchCount }, seasons] = await Promise.all([
    getRankingWithMatchCount(organizationId, selectedSeason),
    getOrganizationSeasons(organizationId)
  ]);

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

      <div className="space-y-1 sm:space-y-3">
        {selectedOrganization ? (
          <RankingActionsRow
            currentSeason={selectedSeason}
            groupName={selectedOrganization.name}
            organizationSlug={selectedOrganization.slug}
            matchCount={matchCount}
            seasons={seasons}
          />
        ) : null}

        <RankingTableQuery key={organizationId} initialPlayers={players} organizationId={organizationId} season={selectedSeason} />
      </div>

      <details className="text-sm text-slate-400">
        <summary className="flex min-h-11 cursor-pointer items-center">Cómo se ordena el ranking</summary>
        <p className="max-w-3xl pb-3">Primero se ordena por puntos de rendimiento. A igualdad de puntos, por más figuras en el período elegido. La figura del partido no suma puntos.</p>
      </details>

      <PublicGroupGrowthCta source="ranking_page" />
    </div>
  );
}
