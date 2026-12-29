import { unstable_noStore as noStore } from "next/cache";
import { cookies } from "next/headers";
import { cache } from "react";

import { readAllRows, readRowsByIds } from "@/lib/supabase/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import { ACTIVE_ORG_COOKIE } from "@/lib/active-org";
import { getSessionIsSuperAdmin } from "@/lib/auth/super-admin";
import {
  buildOrganizationPublicSnapshotPayload,
  buildSnapshotMatchHistoryPage,
  readOrganizationPublicMatchHistorySnapshot,
  readOrganizationPublicStandingsSnapshot,
  readOrganizationPublicSummarySnapshot,
  readOrganizationSportingRevision,
  writeOrganizationPublicSnapshot,
  type OrganizationPublicSummary
} from "@/lib/domain/organization-public-snapshot";
import { calculateGuestDisplayRating } from "@/lib/domain/skill-level";
import { calculatePlayerStats } from "@/lib/domain/stats";
import { rankPlayers } from "@/lib/domain/player-ranking";
import { calculatePlayerActivity, isPlayerAbsent } from "@/lib/domain/player-activity";
import { getCurrentMatchDateInput, getCurrentMatchDateTimeIso } from "@/lib/match-datetime";
import { isMissingSupabaseConfigurationError } from "@/lib/env";
import type { OrganizationMatchesResponse, OrganizationSeasonOption } from "@/lib/query/types";
import type { Database } from "@/types/database";
import type { PlayerComputedStats, TeamSide } from "@/types/domain";
import { supportsMatchExtras } from "@/lib/domain/match-scorers";
import { readMatchLineupSnapshot, type MatchSheetParticipant } from "@/lib/domain/match-sheet";
import { getAnnualOrganizationSeasonStartDate, getAnnualOrganizationSeasonEndDate } from "@/lib/domain/organization-seasons";

type MatchRow = Database["public"]["Tables"]["matches"]["Row"];
type MatchCardRow = Pick<MatchRow, "id" | "scheduled_at" | "modality" | "status" | "season_id" | "team_a_label" | "team_b_label">;
type MatchCardResult = Pick<Database["public"]["Tables"]["match_result"]["Row"],
  "match_id" | "winner_team" | "score_a" | "score_b" | "mvp_player_id" | "mvp_display_name"> & { notes?: string | null };
type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;
type HomeSummaryBase = Omit<OrganizationPublicSummary, "topPlayers">;
type HomeSummaryTopPlayer = OrganizationPublicSummary["topPlayers"][number];

type PublicOrganization = {
  id: string;
  name: string;
  slug: string;
  is_public: boolean;
  created_at: string;
};

type SeasonFilterInput = string | null | undefined;
type ResolvedSeasonFilter =
  | { mode: "all"; season: null }
  | { mode: "empty"; season: null }
  | { mode: "season"; season: OrganizationSeasonOption };

function findOrganizationByKey(organizations: PublicOrganization[], organizationKey?: string | null) {
  if (!organizationKey) return null;
  const normalizedKey = organizationKey.trim().toLowerCase();
  if (!normalizedKey) return null;

  return (
    organizations.find(
      (organization) => organization.slug.toLowerCase() === normalizedKey || organization.id === organizationKey
    ) ?? null
  );
}

function indexBy<T extends { id: string }>(rows: T[]) {
  return new Map(rows.map((row) => [row.id, row]));
}

function notNull<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

function normalizeSeasonFilter(value: SeasonFilterInput) {
  const normalized = (value ?? "current").trim();
  return normalized.length ? normalized : "current";
}

function hasCurrentStandingsData(standings: PlayerComputedStats[]) {
  return standings.every((player) => {
    const recentResults = (player as Partial<PlayerComputedStats>).recentResults;
    return (
      Array.isArray(recentResults) &&
      recentResults.length <= 5 &&
      recentResults.every((result) => result === "V" || result === "E" || result === "D") &&
      typeof player.isInjured === "boolean" &&
      typeof player.isAbsent === "boolean" &&
      typeof player.matchesSinceLastPlayed === "number" &&
      (player.lastPlayedAt === null || typeof player.lastPlayedAt === "string")
    );
  });
}

function normalizeSeasonOption(row: Pick<Database["public"]["Tables"]["organization_seasons"]["Row"], "id" | "label" | "duration_months" | "starts_at" | "ends_at" | "status">): OrganizationSeasonOption {
  return {
    id: row.id,
    label: row.label,
    durationMonths: Number(row.duration_months),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status
  };
}

function isGuestSchemaMissing(error: { message: string } | null) {
  if (!error) return false;
  return /match_guests|team_option_guests/i.test(error.message);
}

async function readOptionalGuestRows<T>(read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Error && isGuestSchemaMissing(error)) return [];
    throw error;
  }
}

type MatchParticipantDisplay = {
  id: string;
  full_name: string;
  photo_path?: string | null;
  photo_updated_at?: string | null;
  current_rating: number | null;
  is_guest: boolean;
};

export type PublicMatchSubstitute = MatchParticipantDisplay & { team: TeamSide | null };

// Keep a finished match's original slot even when the public roster no longer returns the player.
function archivedParticipant(
  lineup: MatchSheetParticipant[] | undefined,
  id: string,
  team: MatchSheetParticipant["team"]
): MatchParticipantDisplay | null {
  if (!lineup) return null;
  const entry = lineup.find((row) => row.source === "player" && row.participantId === `player:${id}` && row.team === team);
  return {
    id,
    full_name: entry?.fullName.trim() || "Jugador archivado",
    is_guest: false,
    photo_path: null,
    photo_updated_at: null,
    current_rating: null
  };
}

async function fetchPublicMatchSubstitutes(
  supabase: SupabaseServerClient,
  matchIds: string[],
  organizationId: string,
  finishedLineup?: MatchSheetParticipant[]
) {
  const result = new Map<string, PublicMatchSubstitute[]>();
  if (!matchIds.length) return result;
  const [roster, guests] = await Promise.all([
    readRowsByIds(matchIds, (ids, from, to) => supabase.from("match_players")
      .select("id, match_id, player_id, substitute_team").in("match_id", ids).eq("is_substitute", true).order("id").range(from, to)),
    readRowsByIds(matchIds, (ids, from, to) => supabase.from("match_guests")
      .select("id, match_id, guest_name, guest_rating, substitute_team").in("match_id", ids).eq("is_substitute", true).order("id").range(from, to))
  ]);
  const players = await readRowsByIds(roster.map((row) => row.player_id), (ids, from, to) => supabase.from("public_players")
    .select("id, full_name, current_rating, photo_path, photo_updated_at").eq("organization_id", organizationId)
    .eq("active", true).in("id", ids).order("id").range(from, to));
  const playersById = indexBy(players);
  for (const row of roster) {
    const player = playersById.get(row.player_id) ?? archivedParticipant(finishedLineup, row.player_id, "OUT");
    if (!player) continue;
    const current = result.get(row.match_id) ?? [];
    current.push({ ...player, is_guest: false, team: row.substitute_team });
    result.set(row.match_id, current);
  }
  for (const guest of guests) {
    const current = result.get(guest.match_id) ?? [];
    current.push({ id: `guest-${guest.id}`, full_name: guest.guest_name, current_rating: calculateGuestDisplayRating(guest.guest_rating), is_guest: true, team: guest.substitute_team });
    result.set(guest.match_id, current);
  }
  return result;
}

function sortParticipantsByRating(players: MatchParticipantDisplay[]) {
  const ranked = players.filter((player) => player.current_rating !== null)
    .sort((a, b) => Number(b.current_rating) - Number(a.current_rating));
  let index = 0;
  return players.map((player) => player.current_rating === null ? player : ranked[index++]);
}

function sortConfirmedMatchesForPublic<T extends { scheduled_at: string | null }>(matches: T[]) {
  const now = Date.parse(getCurrentMatchDateTimeIso());

  return [...matches].sort((left, right) => {
    const leftTime = Date.parse(left.scheduled_at ?? "");
    const rightTime = Date.parse(right.scheduled_at ?? "");
    const leftIsFuture = Number.isFinite(leftTime) && leftTime >= now;
    const rightIsFuture = Number.isFinite(rightTime) && rightTime >= now;

    if (leftIsFuture !== rightIsFuture) return leftIsFuture ? -1 : 1;
    if (!Number.isFinite(leftTime)) return 1;
    if (!Number.isFinite(rightTime)) return -1;

    return leftIsFuture ? leftTime - rightTime : rightTime - leftTime;
  });
}

function buildTopPlayersFromStandings(standings: PlayerComputedStats[], limit = 5): HomeSummaryTopPlayer[] {
  return rankPlayers(standings).slice(0, limit).map((player) => ({
    id: player.playerId,
    full_name: player.playerName,
    photo_path: player.photoPath,
    photo_updated_at: player.photoUpdatedAt,
    current_rating: player.currentRating,
    matches_played: player.matchesPlayed,
    initial_rank: player.initialRank,
    display_order: player.currentRank
  }));
}

export async function getPublicOrganizations(): Promise<PublicOrganization[]> {
  let supabase: SupabaseServerClient;
  try {
    supabase = createSupabasePublicClient();
  } catch (error) {
    if (isMissingSupabaseConfigurationError(error)) return [];
    throw error;
  }

  return readAllRows((from, to) => supabase.from("organizations")
    .select("id, name, slug, is_public, created_at")
    .eq("is_public", true).eq("is_listed", true).is("archived_at", null)
    .order("name", { ascending: true }).order("id").range(from, to));
}

// The picker and its table must use the same list and the same sporting date in one render.
export const getOrganizationSeasons = cache(async (organizationId: string | null): Promise<OrganizationSeasonOption[]> => {
  if (!organizationId) return [];

  let supabase: SupabaseServerClient;
  try {
    supabase = createSupabasePublicClient();
  } catch (error) {
    if (isMissingSupabaseConfigurationError(error)) return [];
    throw error;
  }

  const rows = await readAllRows((from, to) => supabase.from("organization_seasons")
    .select("id, label, duration_months, starts_at, ends_at, status", { count: "exact" }).eq("organization_id", organizationId).order("starts_at", { ascending: false }).order("id").range(from, to));
  const today = getCurrentMatchDateInput();
  // Match the sporting workflow: legacy seasons can start after January 1.
  const currentSeason = rows.find((row) => row.starts_at <= today && row.ends_at >= today);
  const seasons = rows.map((row) => ({ ...normalizeSeasonOption(row), status: row.id === currentSeason?.id ? "active" as const : "closed" as const }));
  if (!currentSeason) {
    const currentStart = getAnnualOrganizationSeasonStartDate();
    seasons.unshift({ id: "current", label: `Temporada ${currentStart.slice(0, 4)}`, durationMonths: 12, startsAt: currentStart, endsAt: getAnnualOrganizationSeasonEndDate(), status: "active" });
  }
  return seasons;
});

async function resolveSeasonFilter(organizationId: string, seasonFilter: SeasonFilterInput): Promise<ResolvedSeasonFilter> {
  const filter = normalizeSeasonFilter(seasonFilter);
  if (filter === "all") return { mode: "all", season: null };

  const seasons = await getOrganizationSeasons(organizationId);
  const season = seasons.find((row) => filter === "current" ? row.status === "active" : row.id === filter.toLowerCase());
  // A synthetic "current" season has no rows, even if older matches have a null season_id.
  if (!season || season.id === "current") return { mode: "empty", season: null };
  return { mode: "season", season };
}

export async function getViewerAdminOrganizations(): Promise<PublicOrganization[]> {
  let supabase: SupabaseServerClient;
  try {
    supabase = await createSupabaseServerClient();
  } catch (error) {
    if (isMissingSupabaseConfigurationError(error)) return [];
    throw error;
  }

  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user?.id || !user.email) return [];

  if (await getSessionIsSuperAdmin(supabase)) {
    return readAllRows((from, to) => supabase.from("organizations").select("id, name, slug, is_public, created_at")
      .is("archived_at", null).order("name", { ascending: true }).order("id").range(from, to));
  }

  const data = await readAllRows((from, to) => supabase.from("organization_admins")
    .select("organizations(id, name, slug, is_public, created_at, archived_at)").eq("admin_id", user.id).order("id").range(from, to));

  const organizations = (data ?? [])
    .map((row) => {
      const relation = row.organizations;
      if (Array.isArray(relation)) return relation[0] ?? null;
      return relation ?? null;
    })
    .filter(
      (value): value is PublicOrganization & { archived_at: null } =>
        Boolean(value && !value.archived_at && typeof value.id === "string" && typeof value.name === "string" && typeof value.slug === "string")
    );

  return organizations.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

async function readActiveOrgCookieSafe(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(ACTIVE_ORG_COOKIE)?.value ?? null;
  } catch {
    // `cookies()` solo es accesible en render dinamico. En contextos estaticos
    // Next.js tira; en ese caso simplemente no hay cookie disponible.
    return null;
  }
}

export async function resolvePublicOrganization(preferredOrganizationKey?: string | null) {
  const organizations = await getPublicOrganizations();
  // Un enlace explícito nunca se reemplaza por el grupo de una visita anterior.
  const key = preferredOrganizationKey ?? await readActiveOrgCookieSafe();
  const selectedOrganization = key == null
    ? (organizations.length === 1 ? organizations[0] : null)
    : typeof key === "string"
      ? findOrganizationByKey(organizations, key) ?? await findActivePublicOrganization(key)
      : null;

  return { organizations, selectedOrganization };
}

async function findActivePublicOrganization(organizationKey?: string | null): Promise<PublicOrganization | null> {
  const key = typeof organizationKey === "string" ? organizationKey.trim().toLowerCase() : "";
  if (!key) return null;
  const client = createSupabasePublicClient();
  let query = client.from("organizations").select("id, name, slug, is_public, created_at")
    .eq("is_public", true).is("archived_at", null);
  query = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key) ? query.eq("id", key) : query.eq("slug", key);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function getConfirmedMatchSummariesLive(
  supabase: SupabaseServerClient,
  organizationId: string,
  limit = 5
): Promise<OrganizationPublicSummary["upcomingMatches"]> {
  const now = getCurrentMatchDateTimeIso();
  const { data, error } = await supabase
    .from("matches")
    .select("id, scheduled_at, modality, status")
    .eq("organization_id", organizationId)
    .eq("status", "confirmed")
    .gt("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .order("id")
    .limit(limit);

  if (error) throw new Error(error.message);

  return (data ?? []).filter(
    (match): match is { id: string; scheduled_at: string; modality: string; status: string } =>
      typeof match.scheduled_at === "string"
  );
}

async function fetchMatchTeams<T extends Pick<MatchRow, "id" | "confirmed_option_id">>(
  supabase: SupabaseServerClient,
  matches: T[],
  results: Promise<Map<string, MatchCardResult>> | Map<string, MatchCardResult>
) {
  // The match already identifies its final option. Resolve only legacy missing pointers.
  // The ownership foreign key guarantees that a non-null option belongs to this match.
  const [resultByMatchId, { confirmedOptions, optionPlayers }] = await Promise.all([
    results,
    (async () => {
      const legacyOptions = await readRowsByIds(matches.filter((match) => !match.confirmed_option_id).map((match) => match.id), (ids, from, to) => supabase.from("team_options")
        .select("id, match_id").in("match_id", ids).eq("is_confirmed", true).order("id").range(from, to));
      const confirmedOptions = [
        ...matches.flatMap((match) => match.confirmed_option_id ? [{ id: match.confirmed_option_id, match_id: match.id }] : []),
        ...legacyOptions
      ];
      const optionPlayers = await readRowsByIds(confirmedOptions.map((option) => option.id), (ids, from, to) => supabase.from("team_option_players")
        .select("team_option_id, player_id, team").in("team_option_id", ids).order("id").range(from, to));
      return { confirmedOptions, optionPlayers };
    })()
  ]);

  const optionByMatchId = new Map(confirmedOptions.map((option) => [option.match_id, option.id]));

  const playersByOptionId = new Map<string, { teamA: string[]; teamB: string[] }>();

  for (const optionPlayer of optionPlayers ?? []) {
    const current = playersByOptionId.get(optionPlayer.team_option_id) ?? {
      teamA: [],
      teamB: []
    };
    if (optionPlayer.team === "A") current.teamA.push(optionPlayer.player_id);
    if (optionPlayer.team === "B") current.teamB.push(optionPlayer.player_id);
    playersByOptionId.set(optionPlayer.team_option_id, current);
  }

  return matches.map((match) => {
    const optionId = optionByMatchId.get(match.id);
    const teams = optionId ? playersByOptionId.get(optionId) : undefined;
    return {
      match,
      result: resultByMatchId.get(match.id) ?? null,
      teamAPlayerIds: teams?.teamA ?? [],
      teamBPlayerIds: teams?.teamB ?? []
    };
  });
}

async function getHomeSummaryBaseLive(organizationId: string | null, upcomingLimit = 5): Promise<HomeSummaryBase> {
  if (!organizationId) {
    return {
      totalPlayers: 0,
      totalFinishedMatches: 0,
      upcomingMatches: []
    };
  }

  const supabase = createSupabasePublicClient();

  const [playersRes, upcomingMatches, finishedRes] = await Promise.all([
    supabase
      .from("public_players")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("active", true),
    getConfirmedMatchSummariesLive(supabase, organizationId, upcomingLimit),
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "finished")
  ]);

  if (playersRes.error) throw new Error(playersRes.error.message);
  if (finishedRes.error) throw new Error(finishedRes.error.message);

  return {
    totalPlayers: playersRes.count ?? 0,
    totalFinishedMatches: finishedRes.count ?? 0,
    upcomingMatches
  };
}

export async function getLandingSummary(organizationId: string | null) {
  noStore();
  return getHomeSummaryBaseLive(organizationId, 1);
}

export async function getHomeSummary(organizationId: string | null): Promise<OrganizationPublicSummary> {
  noStore();
  if (!organizationId) return { totalPlayers: 0, totalFinishedMatches: 0, upcomingMatches: [], topPlayers: [] };

  const supabase = createSupabasePublicClient();
  const [base, currentStandings] = await Promise.all([
    readOrganizationPublicSummarySnapshot(supabase, organizationId).then(async (summary) => {
      if (!summary) return getHomeSummaryBaseLive(organizationId);
      return { ...summary, upcomingMatches: await getConfirmedMatchSummariesLive(supabase, organizationId) };
    }),
    getLiveRanking(organizationId, "current", "summary").then((ranking) => ranking.players)
  ]);
  return { ...base, topPlayers: buildTopPlayersFromStandings(currentStandings) };
}

export async function getRankingPlayers(organizationId: string | null) {
  if (!organizationId) return [];

  const supabase = createSupabasePublicClient();
  const source = await readRankingData(supabase, organizationId, "current", "summary");
  const standings = computeRanking(source, source.seasonFilter).players;
  const playersById = indexBy(source.players);
  return standings.flatMap((stats) => {
    const player = playersById.get(stats.playerId);
    if (!player) return [];
    const { id, full_name, initial_rank, skill_level, display_order, photo_path, photo_updated_at } = player;
    return [{ id, full_name, initial_rank, skill_level, display_order, photo_path, photo_updated_at, current_rating: stats.currentRating }];
  });
}

async function getLiveRanking(
  organizationId: string | null, season: SeasonFilterInput, purpose: "ranking" | "summary" = "ranking"
) {
  if (!organizationId) return { players: [], matchCount: 0 };
  const source = await readRankingData(createSupabasePublicClient(), organizationId, season, purpose);
  return computeRanking(source, source.seasonFilter);
}

function inRankingPeriod(match: Pick<MatchRow, "status" | "season_id">, filter: ResolvedSeasonFilter) {
  return match.status === "finished" && (filter.mode === "all"
    || (filter.mode === "season" && match.season_id === filter.season.id));
}

async function readRankingData(
  supabase: SupabaseServerClient, organizationId: string, season: SeasonFilterInput,
  purpose: "summary" | "ranking" | "snapshot"
) {
  const [seasonFilter, players, matches] = await Promise.all([
    resolveSeasonFilter(organizationId, season),
    readAllRows((from, to) => supabase.from("public_players")
      .select("id, organization_id, full_name, current_rating, initial_rank, skill_level, display_order, photo_path, photo_updated_at, is_injured, created_at")
      .eq("organization_id", organizationId).eq("active", true).order("id").range(from, to)),
    readAllRows((from, to) => {
      // The public lists never use formations, lineup snapshots or editor metadata.
      const query = supabase.from("matches")
        .select("id, organization_id, season_id, scheduled_at, status, confirmed_option_id, modality, team_a_label, team_b_label")
        .eq("organization_id", organizationId);
      const scoped = purpose === "snapshot" ? query.in("status", ["finished", "cancelled"]) : query.eq("status", "finished");
      return scoped.order("scheduled_at", { ascending: purpose !== "snapshot" }).order("id").range(from, to);
    })
  ]);
  // A new year may have no stored season yet. Only that implicit period starts at 1000.
  if (seasonFilter.mode === "empty" && normalizeSeasonFilter(season) !== "current") {
    return { seasonFilter, players: [], withTeams: [], seasonRatings: [], matchPlayerStats: [], activity: null, matchHistory: [] };
  }
  const selected = matches.filter((match) => inRankingPeriod(match, seasonFilter));
  // Activity is always global. The group preview only needs the top five of this season.
  const finished = purpose === "snapshot" ? matches.filter((match) => match.status === "finished") : matches;
  const statsMatches = purpose === "snapshot" ? finished : selected;
  const results = fetchMatchResultsByIds(supabase, (purpose === "summary" ? selected : matches).map((match) => match.id));
  const [withTeams, seasonRatings, matchPlayerStats, resultsById] = await Promise.all([
    fetchMatchTeams(supabase, purpose === "summary" ? selected : finished, results),
    seasonFilter.mode === "season"
      ? readAllRows((from, to) => supabase.from("organization_season_player_ratings")
        .select("player_id, current_rating").eq("season_id", seasonFilter.season.id).order("player_id").range(from, to))
      : Promise.resolve([]),
    purpose === "summary" ? Promise.resolve([]) : readRowsByIds(statsMatches.map((match) => match.id),
      (ids, from, to) => supabase.from("match_player_stats").select("player_id, match_id, goals, assists")
        .in("match_id", ids).order("id").range(from, to)),
    results
  ]);
  const activity = purpose === "summary" ? null : calculatePlayerActivity(players, withTeams);
  const matchHistory = purpose === "snapshot"
    ? matches.map((match) => normalizeMatchCard(match, resultsById.get(match.id)))
    : [];
  return { seasonFilter, players, withTeams, seasonRatings, matchPlayerStats, activity, matchHistory };
}

function computeRanking(source: Awaited<ReturnType<typeof readRankingData>>, filter: ResolvedSeasonFilter) {
  const { players, withTeams, seasonRatings, matchPlayerStats, activity } = source;
  const finishedMatches = withTeams.filter(({ match }) => inRankingPeriod(match, filter));
  const matchIds = new Set(finishedMatches.map(({ match }) => match.id));
  const ratings = new Map(seasonRatings.map((row) => [row.player_id, Number(row.current_rating)]));
  const standings = calculatePlayerStats({
    players: filter.mode === "all" ? players : players.map((player) => ({
      ...player, current_rating: ratings.get(player.id) ?? 1000
    })),
    finishedMatches,
    matchPlayerStats: matchPlayerStats.filter((row) => matchIds.has(row.match_id))
  });
  return {
    players: activity ? standings.map((stats) => ({ ...stats, ...activity.get(stats.playerId) })) : standings,
    matchCount: finishedMatches.length
  };
}

export async function getRankingWithMatchCount(organizationId: string | null, season: string) {
  if (!organizationId || season !== "all") return getLiveRanking(organizationId, season);

  const supabase = createSupabasePublicClient();
  const standings = await readOrganizationPublicStandingsSnapshot(supabase, organizationId);
  if (!standings || !hasCurrentStandingsData(standings)) return getLiveRanking(organizationId, season);

  // Current injury and calendar absence must not depend on cached activity. No single
  // player necessarily played every match, so a cached table also needs a group count.
  const [roster, result] = await Promise.all([
    readAllRows((from, to) => supabase.from("public_players")
      .select("id, is_injured").eq("organization_id", organizationId).eq("active", true).order("id").range(from, to)),
    supabase.from("matches").select("id", { head: true, count: "exact" })
      .eq("organization_id", organizationId).eq("status", "finished")
  ]);
  const currentPlayers = indexBy(roster);
  const now = new Date();
  const players = standings.filter((player) => currentPlayers.has(player.playerId)).map((player) => {
    const isInjured = currentPlayers.get(player.playerId)?.is_injured === true;
    return {
      ...player,
      isInjured,
      isAbsent: isPlayerAbsent({
        isInjured,
        matchesSinceLastPlayed: player.matchesSinceLastPlayed ?? 0,
        lastPlayedAt: player.lastPlayedAt ?? null
      }, now)
    };
  });
  return { players, matchCount: result.error ? null : result.count };
}

export async function getPlayersWithStats(organizationId: string | null, options?: { season?: SeasonFilterInput }) {
  return (await getRankingWithMatchCount(organizationId, normalizeSeasonFilter(options?.season))).players;
}

// Metadata and the page share a public read only within the same render request.
export const getPlayerDetails = cache(async (playerId: string, organizationKey?: string | null, season = "current") => {
  const supabase = createSupabasePublicClient();
  let query = supabase.from("public_players")
    .select("id, organization_id, full_name, current_rating, is_injured, photo_path, photo_updated_at")
    .eq("id", playerId).eq("active", true);

  const requestedGroup = organizationKey != null ? await findActivePublicOrganization(organizationKey) : null;
  if (organizationKey != null && !requestedGroup) return null;
  if (requestedGroup) query = query.eq("organization_id", requestedGroup.id);

  const { data: player, error: playerError } = await query.maybeSingle();
  if (playerError?.code === "22P02") return null;
  if (playerError) throw new Error(playerError.message);
  if (!player) return null;

  const [allStats, organization, { data: ratingHistory, error: ratingHistoryError }] = await Promise.all([
    getPlayersWithStats(player.organization_id, { season }),
    requestedGroup ?? findActivePublicOrganization(player.organization_id),
    supabase.from("rating_history")
      .select("id, match_id, rating_before, rating_after, delta, created_at")
      .eq("player_id", playerId).order("created_at", { ascending: false }).limit(12)
  ]);
  if (ratingHistoryError) throw new Error(ratingHistoryError.message);
  const playerStats = allStats.find((item) => item.playerId === playerId);

  return {
    player,
    organization,
    playerStats,
    ratingHistory: ratingHistory ?? []
  };
});

function normalizeMatchCard(match: MatchCardRow, result?: MatchCardResult | null) {
  return {
    id: match.id,
    scheduledAt: match.scheduled_at,
    modality: match.modality,
    status: match.status,
    team_a_label: match.team_a_label ?? null,
    team_b_label: match.team_b_label ?? null,
    scoreA: result?.score_a ?? null,
    scoreB: result?.score_b ?? null,
    winnerTeam: result?.winner_team ?? null,
    seasonId: match.season_id ?? null,
    mvpDisplayName: result?.mvp_display_name ?? null
  };
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value as number));
}

async function fetchMatchResultsByIds(supabase: SupabaseServerClient, matchIds: string[], includeNotes = false) {
  const data = await readRowsByIds<MatchCardResult>(matchIds, (ids, from, to) => {
    const table = supabase.from("match_result");
    const query = includeNotes
      ? table.select("match_id, winner_team, score_a, score_b, mvp_player_id, mvp_display_name, notes")
      : table.select("match_id, winner_team, score_a, score_b, mvp_player_id, mvp_display_name");
    return query.in("match_id", ids).order("id").range(from, to);
  });
  return new Map(data.map((result) => [result.match_id, result]));
}

async function getMatchHistoryCardsPageLive(
  organizationId: string | null,
  params?: {
    page?: number;
    pageSize?: number;
    season?: SeasonFilterInput;
  }
): Promise<OrganizationMatchesResponse> {
  const page = normalizePositiveInteger(params?.page, 1);
  const pageSize = Math.min(10, normalizePositiveInteger(params?.pageSize, 10));

  if (!organizationId) {
    return buildSnapshotMatchHistoryPage({
      organizationId: null,
      matchHistory: [],
      page,
      pageSize
    });
  }

  const supabase = createSupabasePublicClient();
  const seasonFilter = await resolveSeasonFilter(organizationId, params?.season);
  if (seasonFilter.mode === "empty") return buildSnapshotMatchHistoryPage({ organizationId, matchHistory: [], page, pageSize });
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const historyQuery = (head = false) => {
    let query = supabase
      .from("matches")
      .select("id, scheduled_at, modality, status, season_id, team_a_label, team_b_label", { count: "exact", head })
      .eq("organization_id", organizationId)
      .in("status", ["finished", "cancelled"]);
    if (seasonFilter.mode === "season") query = query.eq("season_id", seasonFilter.season.id);
    return query;
  };

  const response = await historyQuery().order("scheduled_at", { ascending: false }).order("id").range(from, to);
  let finishedMatches = response.data;
  let count = response.count;
  if (response.error?.code === "PGRST103") {
    // PostgREST rejects offsets beyond the filtered rows. Count without a range to distinguish
    // an empty page from a database failure, keeping the same group and season restrictions.
    const countResponse = await historyQuery(true);
    if (countResponse.error) throw new Error(countResponse.error.message || "No se pudo obtener la cantidad de partidos.");
    const exactCount = countResponse.count;
    if (exactCount === null || !Number.isSafeInteger(exactCount) || exactCount < 0 || from < exactCount) {
      throw new Error(response.error.message);
    }
    finishedMatches = [];
    count = exactCount;
  } else if (response.error) {
    throw new Error(response.error.message);
  }

  const matches = finishedMatches ?? [];
  const resultsByMatchId = await fetchMatchResultsByIds(supabase, matches.map((match) => match.id));
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    organizationId,
    matches: matches.map((match) => normalizeMatchCard(match, resultsByMatchId.get(match.id) ?? null)),
    pagination: {
      page,
      pageSize,
      totalCount: total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1
    }
  };
}

export async function getMatchHistoryCardsPage(
  organizationId: string | null,
  params?: {
    page?: number;
    pageSize?: number;
    season?: SeasonFilterInput;
  }
) {
  const page = normalizePositiveInteger(params?.page, 1);
  const pageSize = Math.min(10, normalizePositiveInteger(params?.pageSize, 10));

  if (!organizationId) {
    return buildSnapshotMatchHistoryPage({
      organizationId: null,
      matchHistory: [],
      page,
      pageSize
    });
  }

  if (normalizeSeasonFilter(params?.season) === "all") {
    const supabase = createSupabasePublicClient();
    const matchHistory = await readOrganizationPublicMatchHistorySnapshot(supabase, organizationId);
    // Older snapshots predate team labels. Read live until the next snapshot refresh
    // rather than presenting default names for teams that may have custom names.
    if (matchHistory?.every((match) => "team_a_label" in match && "team_b_label" in match)) {
      return buildSnapshotMatchHistoryPage({
        organizationId,
        matchHistory,
        page,
        pageSize
      });
    }
  }

  return getMatchHistoryCardsPageLive(organizationId, { page, pageSize, season: params?.season });
}

export async function getMatchCalendarActivity(
  organizationId: string | null,
  season?: string
): Promise<{
  matches: { id: string; scheduledAt: string; modality: string }[];
  season: OrganizationSeasonOption | null;
}> {
  if (!organizationId) return { matches: [], season: null };

  const supabase = createSupabasePublicClient();
  const seasonFilter = await resolveSeasonFilter(organizationId, season);
  if (seasonFilter.mode === "empty") return { matches: [], season: null };
  const matches = await readAllRows((from, to) => {
    let query = supabase
      .from("matches")
      .select("id, scheduled_at, modality", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "finished");
    if (seasonFilter.mode === "season") query = query.eq("season_id", seasonFilter.season.id);
    return query.order("scheduled_at", { ascending: true }).order("id").range(from, to);
  });

  return {
    matches: matches.map((match) => ({
      id: match.id,
      scheduledAt: match.scheduled_at,
      modality: match.modality
    })),
    season: seasonFilter.season
  };
}

export async function getMatchHistoryCards(organizationId: string | null) {
  const data = await getMatchHistoryCardsPage(organizationId, {
    page: 1,
    pageSize: 10
  });
  return data.matches;
}

export async function refreshOrganizationPublicSnapshot(organizationId: string) {
  const publicClient = createSupabasePublicClient();
  const expectedRevision = await readOrganizationSportingRevision(publicClient, organizationId);
  if (expectedRevision === null) return null;
  const [upcomingMatches, source] = await Promise.all([
    getConfirmedMatchSummariesLive(publicClient, organizationId),
    readRankingData(publicClient, organizationId, "current", "snapshot")
  ]);
  // One consistent set of results and starting players feeds all three projections.
  const currentStandings = computeRanking(source, source.seasonFilter).players;
  const { players: allTimeStandings, matchCount } = computeRanking(source, { mode: "all", season: null });
  const summary = {
    totalPlayers: allTimeStandings.length,
    totalFinishedMatches: matchCount,
    upcomingMatches,
    topPlayers: buildTopPlayersFromStandings(currentStandings)
  };
  const payload = buildOrganizationPublicSnapshotPayload({
    summary,
    standings: allTimeStandings,
    matchHistory: source.matchHistory
  });
  const writer = await createSupabaseServerClient();
  const persisted = await writeOrganizationPublicSnapshot(writer, organizationId, payload, expectedRevision);
  return persisted ? payload : null;
}

export async function refreshOrganizationPublicSnapshotSafe(organizationId: string | null | undefined) {
  if (!organizationId) return;

  try {
    await refreshOrganizationPublicSnapshot(organizationId);
  } catch (error) {
    console.warn("[public-snapshot] No se pudo refrescar el snapshot del grupo.", {
      organizationId,
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

export async function getUpcomingConfirmedMatches(organizationId: string | null) {
  noStore();
  if (!organizationId) return [];

  const supabase = createSupabasePublicClient();
  const now = getCurrentMatchDateTimeIso();
  const data = await readAllRows((from, to) => supabase.from("matches")
    .select("id, scheduled_at, modality, location, confirmed_option_id, goalkeeper_player_ids, team_a_label, team_b_label")
    .eq("organization_id", organizationId).eq("status", "confirmed").gt("scheduled_at", now)
    .order("scheduled_at", { ascending: true }).order("id").range(from, to));

  const [matchesWithTeams, substitutesByMatch] = await Promise.all([
    fetchMatchTeams(supabase, data, new Map<string, MatchCardResult>()),
    fetchPublicMatchSubstitutes(supabase, (data ?? []).filter((match) => supportsMatchExtras(match.modality)).map((match) => match.id), organizationId)
  ]);
  const playerIds = matchesWithTeams.flatMap((match) => [...match.teamAPlayerIds, ...match.teamBPlayerIds]);
  const optionIds = matchesWithTeams.map((match) => match.match.confirmed_option_id).filter(notNull);

  const [players, safeOptionGuests] = await Promise.all([
    readRowsByIds(playerIds, (ids, from, to) => supabase.from("public_players")
      .select("id, full_name, current_rating, photo_path, photo_updated_at").eq("organization_id", organizationId).eq("active", true).in("id", ids).order("id").range(from, to)),
    readOptionalGuestRows(() => readRowsByIds(optionIds, (ids, from, to) => supabase.from("team_option_guests")
      .select("team_option_id, guest_id, team").in("team_option_id", ids).order("id").range(from, to)))
  ]);
  const guestIds = safeOptionGuests.map((guest) => guest.guest_id);
  const safeGuests = await readOptionalGuestRows(() => readRowsByIds(guestIds, (ids, from, to) => supabase.from("match_guests")
    .select("id, guest_name, guest_rating").in("id", ids).order("id").range(from, to)));

  const playersById = new Map(
    (players ?? []).map((player) => [
      player.id,
      {
        ...player,
        is_guest: false
      }
    ])
  );
  const guestsById = new Map(
    safeGuests.map((guest) => [
      guest.id,
      {
        id: `guest-${guest.id}`,
        full_name: guest.guest_name,
        current_rating: calculateGuestDisplayRating(guest.guest_rating),
        is_guest: true
      }
    ])
  );

  const matchItemsById = new Map(matchesWithTeams.map((item) => [item.match.id, item]));

  return sortConfirmedMatchesForPublic(matchesWithTeams.map((item) => item.match)).map((match) => {
    const item = matchItemsById.get(match.id);
    if (!item) throw new Error("No se encontro el partido confirmado al ordenar la agenda publica.");
    return {
      ...item,
      substitutes: (substitutesByMatch.get(item.match.id) ?? []).filter((player) => player.is_guest
        ? !safeOptionGuests.some((guest) => guest.team_option_id === item.match.confirmed_option_id && `guest-${guest.guest_id}` === player.id)
        : !item.teamAPlayerIds.includes(player.id) && !item.teamBPlayerIds.includes(player.id)),
      teamAPlayers: sortParticipantsByRating([
        ...item.teamAPlayerIds.map((id) => playersById.get(id)).filter(notNull),
        ...safeOptionGuests
          .filter((guest) => guest.team_option_id === item.match.confirmed_option_id && guest.team === "A")
          .map((guest) => guestsById.get(guest.guest_id))
          .filter(notNull)
      ]),
      teamBPlayers: sortParticipantsByRating([
        ...item.teamBPlayerIds.map((id) => playersById.get(id)).filter(notNull),
        ...safeOptionGuests
          .filter((guest) => guest.team_option_id === item.match.confirmed_option_id && guest.team === "B")
          .map((guest) => guestsById.get(guest.guest_id))
          .filter(notNull)
      ])
    };
  });
}

export const getMatchDetails = cache(async (matchId: string, organizationKey?: string | null) => {
  const supabase = createSupabasePublicClient();
  let query = supabase.from("matches")
    .select("id, organization_id, scheduled_at, status, modality, location, confirmed_option_id, goalkeeper_player_ids, team_a_label, team_b_label, formation_data, lineup_snapshot")
    .eq("id", matchId);

  const requestedGroup = organizationKey != null ? await findActivePublicOrganization(organizationKey) : null;
  if (organizationKey != null && !requestedGroup) return null;
  if (requestedGroup) query = query.eq("organization_id", requestedGroup.id);

  const { data: match, error: matchError } = await query.maybeSingle();
  if (matchError?.code === "22P02") return null;
  if (matchError) throw new Error(matchError.message);
  if (!match) return null;

  const finishedLineup = match.status === "finished" ? readMatchLineupSnapshot(match.lineup_snapshot) : undefined;
  const [organization, withTeams, substitutesByMatch] = await Promise.all([
    requestedGroup ?? findActivePublicOrganization(match.organization_id),
    fetchMatchTeams(supabase, [match], fetchMatchResultsByIds(supabase, [match.id], true)),
    fetchPublicMatchSubstitutes(supabase, supportsMatchExtras(match.modality) ? [matchId] : [], match.organization_id, finishedLineup)
  ]);
  const details = withTeams[0];
  if (!details) {
    return {
      organization,
      match,
      result: null,
      substitutes: substitutesByMatch.get(matchId) ?? [],
      teamAPlayers: [],
      teamBPlayers: []
    };
  }

  const playerIds = [...details.teamAPlayerIds, ...details.teamBPlayerIds];
  const [players, safeOptionGuests] = await Promise.all([
    readRowsByIds(playerIds, (ids, from, to) => supabase.from("public_players")
      .select("id, full_name, current_rating, photo_path, photo_updated_at").eq("organization_id", match.organization_id)
      .eq("active", true).in("id", ids).order("id").range(from, to)),
    readOptionalGuestRows(() => readRowsByIds(details.match.confirmed_option_id ? [details.match.confirmed_option_id] : [], (ids, from, to) => supabase.from("team_option_guests")
      .select("team_option_id, guest_id, team").in("team_option_id", ids).order("id").range(from, to)))
  ]);
  const guestIds = safeOptionGuests.map((guest) => guest.guest_id);
  const safeGuests = await readOptionalGuestRows(() => readRowsByIds(guestIds, (ids, from, to) => supabase.from("match_guests")
    .select("id, guest_name, guest_rating").in("id", ids).order("id").range(from, to)));

  const playersById = new Map(
    (players ?? []).map((player) => [
      player.id,
      {
        ...player,
        is_guest: false
      }
    ])
  );
  const guestsById = new Map(
    safeGuests.map((guest) => [
      guest.id,
      {
        id: `guest-${guest.id}`,
        full_name: guest.guest_name,
        current_rating: calculateGuestDisplayRating(guest.guest_rating),
        is_guest: true
      }
    ])
  );

  return {
    organization,
    match: details.match,
    result: details.result,
    substitutes: (substitutesByMatch.get(matchId) ?? []).filter((player) => player.is_guest
      ? !safeOptionGuests.some((guest) => `guest-${guest.guest_id}` === player.id)
      : !details.teamAPlayerIds.includes(player.id) && !details.teamBPlayerIds.includes(player.id)),
    teamAPlayers: sortParticipantsByRating([
      ...details.teamAPlayerIds.map((id) => playersById.get(id) ?? archivedParticipant(finishedLineup, id, "A")).filter(notNull),
      ...safeOptionGuests
        .filter((guest) => guest.team === "A")
        .map((guest) => guestsById.get(guest.guest_id))
        .filter(notNull)
    ]),
    teamBPlayers: sortParticipantsByRating([
      ...details.teamBPlayerIds.map((id) => playersById.get(id) ?? archivedParticipant(finishedLineup, id, "B")).filter(notNull),
      ...safeOptionGuests
        .filter((guest) => guest.team === "B")
        .map((guest) => guestsById.get(guest.guest_id))
        .filter(notNull)
    ])
  };
});
