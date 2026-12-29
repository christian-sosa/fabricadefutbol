import { PublicGroupGrowthCta } from "@/components/groups/public-group-growth-cta";
import { GroupSeasonHeader } from "@/components/groups/group-season-header";
import { isUnavailableSeason, UnavailableSeason } from "@/components/groups/season-filter-links";
import { GroupPicker } from "@/components/groups/group-picker";
import { MatchHistoryToolbar } from "@/components/matches/match-history-toolbar";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { MatchesHistoryQueryTable } from "@/components/matches/matches-history-query-table";
import { MatchActivityCalendar } from "@/components/matches/match-activity-calendar";
import { getCurrentMatchDateInput } from "@/lib/match-datetime";
import { parseMatchHistoryPage, parseMatchHistorySeason } from "@/lib/match-history-navigation";
import {
  getMatchCalendarActivity,
  getMatchHistoryCardsPage,
  getOrganizationSeasons,
  getViewerAdminOrganizations,
  resolvePublicOrganization
} from "@/lib/queries/public";
import { buildPublicMetadata } from "@/lib/seo";

export const metadata = buildPublicMetadata({
  title: "Historial de partidos de fútbol",
  description:
    "Revisá los resultados, equipos y fechas de los partidos de tu grupo de fútbol. Consultá el historial por temporada y volvé a compartir cada partido.",
  path: "/matches"
});

export default async function MatchesPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; season?: string; page?: string; view?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const selectedSeason = parseMatchHistorySeason(resolvedSearchParams.season);
  const selectedPage = parseMatchHistoryPage(resolvedSearchParams.page);
  const showCalendar = resolvedSearchParams.view === "calendar";
  const [{ organizations, selectedOrganization }, viewerAdminOrganizations] = await Promise.all([
    resolvePublicOrganization(resolvedSearchParams.org),
    getViewerAdminOrganizations()
  ]);
  if (!selectedOrganization) {
    return <GroupPicker title="Historial de partidos" basePath={showCalendar ? "/matches?view=calendar" : "/matches"}
      unavailable={resolvedSearchParams.org != null} organizations={organizations} quickOrganizations={viewerAdminOrganizations} />;
  }
  const [initialMatchesData, calendarData, seasons] = await Promise.all([
    showCalendar ? Promise.resolve(undefined) : getMatchHistoryCardsPage(selectedOrganization.id, {
      page: selectedPage,
      pageSize: 10,
      season: selectedSeason
    }),
    showCalendar ? getMatchCalendarActivity(selectedOrganization.id, selectedSeason) : Promise.resolve(null),
    getOrganizationSeasons(selectedOrganization.id)
  ]);

  return (
    <div className="space-y-4">
      <GroupSeasonHeader page="/matches" group={selectedOrganization} season={selectedSeason}>
        <OrganizationSwitcher
          basePath={showCalendar ? "/matches?view=calendar" : "/matches"}
          currentOrganizationSlug={selectedOrganization?.slug}
          label="Elegir grupo"
          organizations={organizations}
          pickerOnly={Boolean(selectedOrganization)}
          quickOrganizations={viewerAdminOrganizations}
        />
      </GroupSeasonHeader>

      <div className="space-y-1 sm:space-y-3">
        {isUnavailableSeason(seasons, selectedSeason) ? (
          <UnavailableSeason basePath="/matches" organizationSlug={selectedOrganization.slug} view={showCalendar ? "calendar" : undefined} />
        ) : calendarData ? (
          <>
            <MatchHistoryToolbar
              calendar
              matchCount={calendarData.matches.length}
              organizationSlug={selectedOrganization.slug}
              page={selectedPage}
              season={selectedSeason}
              seasons={seasons}
            />
            <MatchActivityCalendar
              historyPage={selectedPage}
              key={`${selectedOrganization.id}:${selectedSeason}:${calendarData.season?.id ?? ""}`}
              matches={calendarData.matches}
              organizationSlug={selectedOrganization.slug}
              season={selectedSeason}
              seasonStartsAt={calendarData.season?.startsAt}
              seasonEndsAt={calendarData.season?.endsAt}
              today={getCurrentMatchDateInput()}
            />
          </>
        ) : (
          <MatchesHistoryQueryTable
            initialData={initialMatchesData}
            initialPage={selectedPage}
            organizationId={selectedOrganization?.id ?? null}
            organizationSlug={selectedOrganization?.slug}
            pageSize={10}
            season={selectedSeason}
            seasons={seasons}
          />
        )}
      </div>

      <PublicGroupGrowthCta source="matches_page" />
    </div>
  );
}
