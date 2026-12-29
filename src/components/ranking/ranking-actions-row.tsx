"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { GroupShareActions } from "@/components/groups/group-share-actions";
import { buildSeasonHref, SeasonToolbar, selectedSeasonOption } from "@/components/groups/season-filter-links";
import { withShareTracking } from "@/lib/growth";
import type { OrganizationSeasonOption } from "@/lib/query/types";

export type RankingToolbar = {
  baseUrl: string;
  groupName: string;
  organizationSlug: string;
  seasons: OrganizationSeasonOption[];
};

type RankingActionsRowProps = RankingToolbar & {
  currentSeason: string;
  matchCount: number | null;
};

// La tabla puede recibir el primer resultado antes de que el selector tenga el ID del año.
function RefreshSeasonCatalog() {
  const router = useRouter();
  const requested = useRef(false);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    router.refresh();
  }, [router]);
  return null;
}

export function RankingActionsRow({ currentSeason, groupName, organizationSlug, matchCount, seasons, baseUrl }: RankingActionsRowProps) {
  // A link shared in December should still open the same season after rollover.
  const selected = selectedSeasonOption(seasons, currentSeason);
  const path = buildSeasonHref("/ranking", organizationSlug, selected?.id ?? currentSeason);
  return (
    <SeasonToolbar basePath="/ranking" currentSeason={currentSeason} organizationSlug={organizationSlug}
      matchCount={matchCount} seasons={seasons}>
      {currentSeason === "current" && selected?.id === "current" && (matchCount ?? 0) > 0 ? (
        <RefreshSeasonCatalog key={`${organizationSlug}:${selected.startsAt}`} />
      ) : null}
      {currentSeason === "all" || (selected && selected.id !== "current") ? <GroupShareActions
        groupName={groupName}
        rankingUrl={new URL(withShareTracking(path, "ranking"), baseUrl).toString()}
        rankingPeriod={currentSeason === "all" ? "Histórico" : selected?.label}
        source="ranking_page"
      /> : null}
    </SeasonToolbar>
  );
}
