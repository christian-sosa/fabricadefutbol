import Link from "next/link";

import { SeasonToolbar } from "@/components/groups/season-filter-links";
import { secondaryActionClass } from "@/components/ui/styles";
import { buildMatchHistoryHref } from "@/lib/match-history-navigation";
import type { OrganizationSeasonOption } from "@/lib/query/types";
import { cn } from "@/lib/utils";

type MatchHistoryToolbarProps = {
  organizationSlug: string;
  season: string;
  seasons: OrganizationSeasonOption[];
  page: number;
  matchCount?: number;
  includesCancelled?: boolean;
  calendar?: boolean;
};

export function MatchHistoryToolbar({ organizationSlug, season, seasons, page, matchCount, includesCancelled, calendar }: MatchHistoryToolbarProps) {
  return (
    <SeasonToolbar
      basePath="/matches"
      currentSeason={season}
      organizationSlug={organizationSlug}
      seasons={seasons}
      view={calendar ? "calendar" : undefined}
      matchCount={matchCount}
      countNote={includesCancelled ? "se cuentan los cancelados" : undefined}
    >
      <Link
        className={cn(secondaryActionClass, "gap-1.5 max-sm:border-transparent max-sm:bg-transparent max-sm:px-1 max-sm:text-xs max-sm:text-accent")}
        href={buildMatchHistoryHref({ organizationSlug, season, page, view: calendar ? undefined : "calendar" })}
        prefetch={false}
      >
        <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24">
          {calendar ? <path d="M4 6h1M4 12h1M4 18h1M9 6h11M9 12h11M9 18h11" />
            : <><rect height="17" rx="2" width="18" x="3" y="5" /><path d="M16 3v4M8 3v4M3 11h18M8 16h2M14 16h2" /></>}
        </svg>
        {calendar ? "Volver a la lista" : "Ver calendario"}
      </Link>
    </SeasonToolbar>
  );
}
