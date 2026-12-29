import { isActivityDate } from "@/lib/match-activity";

export function parseMatchHistoryPage(value: string | string[] | null | undefined) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page <= 100_000 ? page : 1;
}

export function isMatchId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function parseMatchHistorySeason(value: string | string[] | null | undefined) {
  if (value === "all") return value;
  return isMatchId(value) ? value.toLowerCase() : "current";
}

export type MatchCalendarQuery = {
  from?: string | null;
  to?: string | null;
  month?: string | null;
  day?: string | null;
};

export function parseMatchCalendar({ from, to, month, day }: MatchCalendarQuery) {
  const range = typeof from === "string" && typeof to === "string" &&
    isActivityDate(from) && isActivityDate(to) && from <= to ? { from, to } : undefined;
  const selectedMonth = typeof month === "string" && isActivityDate(`${month}-01`)
    && (!range || (month >= range.from.slice(0, 7) && month <= range.to.slice(0, 7))) ? month : undefined;
  const selectedDay = typeof day === "string" && isActivityDate(day) &&
    (!selectedMonth || day.startsWith(selectedMonth)) &&
    (!range || (day >= range.from && day <= range.to)) ? day : undefined;
  return { ...range, month: selectedMonth ?? selectedDay?.slice(0, 7), day: selectedDay };
}

export function buildMatchHistoryHref(params: {
  organizationSlug?: string | null;
  season?: string | null;
  page?: number;
  matchId?: string;
  view?: string;
  calendar?: MatchCalendarQuery;
}) {
  const search = new URLSearchParams();
  if (params.organizationSlug) search.set("org", params.organizationSlug);
  const season = parseMatchHistorySeason(params.season);
  const page = parseMatchHistoryPage(String(params.page ?? 1));
  if (season !== "current") search.set("season", season);
  if (page > 1) search.set("page", String(page));
  if (params.view === "calendar") {
    search.set("view", "calendar");
    if (params.calendar) {
      const calendar = parseMatchCalendar(params.calendar);
      for (const key of ["from", "to", "month", "day"] as const) {
        const value = calendar[key];
        if (value) search.set(key, value);
      }
    }
  }
  const pathname = params.matchId ? `/matches/${encodeURIComponent(params.matchId)}` : "/matches";
  return search.size ? `${pathname}?${search.toString()}` : pathname;
}
