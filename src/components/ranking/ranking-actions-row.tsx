import { GroupShareActions } from "@/components/groups/group-share-actions";
import { buildSeasonHref, SeasonToolbar, selectedSeasonOption } from "@/components/groups/season-filter-links";
import { withShareTracking } from "@/lib/growth";
import { buildAbsolutePublicUrl } from "@/lib/public-url";
import type { OrganizationSeasonOption } from "@/lib/query/types";

type RankingActionsRowProps = {
  currentSeason: string;
  groupName: string;
  organizationSlug: string;
  matchCount: number | null;
  seasons: OrganizationSeasonOption[];
};

export function RankingActionsRow({ currentSeason, groupName, organizationSlug, matchCount, seasons }: RankingActionsRowProps) {
  // A link shared in December should still open the same season after rollover.
  const selected = selectedSeasonOption(seasons, currentSeason);
  const path = buildSeasonHref("/ranking", organizationSlug, selected?.id ?? currentSeason);
  return (
    <SeasonToolbar basePath="/ranking" currentSeason={currentSeason} organizationSlug={organizationSlug}
      matchCount={matchCount} seasons={seasons}>
      <GroupShareActions
        groupName={groupName}
        rankingUrl={buildAbsolutePublicUrl(withShareTracking(path, "ranking"))}
        rankingPeriod={currentSeason === "all" ? "Histórico" : selected?.label}
        source="ranking_page"
      />
    </SeasonToolbar>
  );
}
