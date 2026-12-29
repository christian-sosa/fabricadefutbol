import { isMatchId } from "@/lib/match-history-navigation";
import { calculateReferralFunnel } from "@/lib/analytics/referral-funnel";
import { calculateGroupActivation } from "@/lib/analytics/group-activation";
import { getCurrentMatchDateTimeIso } from "@/lib/match-datetime";
import { readAllRows } from "@/lib/queries/read-all-rows";
import { readRowsByIds } from "@/lib/supabase/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { calculateGuestDisplayRating, parseGuestSkillLevelValue } from "@/lib/domain/skill-level";
import {
  countPendingInvitesByOrganization,
  fetchPendingInvitesForOrganization
} from "@/lib/queries/invites";
import { unstable_noStore as noStore } from "next/cache";

function notNull<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

const BUSINESS_METRICS_TIME_ZONE = "America/Buenos_Aires";

function formatMonthLabel(date: Date, timeZone = BUSINESS_METRICS_TIME_ZONE) {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone,
    month: "long",
    year: "numeric"
  }).format(date);
}

function isGuestSchemaMissing(error: { message: string } | null) {
  if (!error) return false;
  return /match_guests|team_option_guests/i.test(error.message);
}

type AdminClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function getMatchPriorities(supabase: AdminClient, organizationId: string) {
  const now = getCurrentMatchDateTimeIso();
  const matches = () => supabase.from("matches")
    .select("id, scheduled_at, modality, status", { count: "exact" })
    .eq("organization_id", organizationId);
  const [drafts, past, future, finished, repeat] = await Promise.all([
    matches().eq("status", "draft").order("scheduled_at", { ascending: false }).order("id", { ascending: false }).limit(1),
    matches().eq("status", "confirmed").lte("scheduled_at", now).order("scheduled_at").order("id").limit(1),
    matches().eq("status", "confirmed").gt("scheduled_at", now).order("scheduled_at").order("id").limit(1),
    supabase.from("matches").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).eq("status", "finished"),
    supabase.from("matches").select("id, scheduled_at, modality, status")
      .eq("organization_id", organizationId).in("status", ["confirmed", "finished"]).lte("scheduled_at", now)
      .order("scheduled_at", { ascending: false }).order("id", { ascending: false }).limit(1)
  ]);

  for (const { error } of [drafts, past, future, finished, repeat]) {
    if (error) throw new Error(error.message);
  }
  return {
    draftsCount: drafts.count ?? 0,
    pendingResultsCount: past.count ?? 0,
    confirmedCount: (past.count ?? 0) + (future.count ?? 0),
    finishedCount: finished.count ?? 0,
    draftMatch: drafts.data?.[0] ?? null,
    pendingResult: past.data?.[0] ?? null,
    nextMatch: future.data?.[0] ?? null,
    repeatMatch: repeat.data?.[0] ?? null
  };
}

export async function getAdminDashboardData(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const [priorities, players, recent] = await Promise.all([
    getMatchPriorities(supabase, organizationId),
    supabase.from("players").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).eq("active", true),
    supabase.from("matches").select("id, scheduled_at, modality, status")
      .eq("organization_id", organizationId)
      .order("scheduled_at", { ascending: false }).order("id", { ascending: false }).limit(4)
  ]);
  if (players.error) throw new Error(players.error.message);
  if (recent.error) throw new Error(recent.error.message);
  return { ...priorities, playersCount: players.count ?? 0, latestMatches: recent.data ?? [] };
}

function adminMatchRows(supabase: AdminClient, organizationId: string) {
  return supabase.from("matches")
    .select("id, scheduled_at, modality, status, location", { count: "exact" })
    .eq("organization_id", organizationId)
    .order("scheduled_at", { ascending: false })
    .order("id", { ascending: false });
}

export async function getAdminMatches(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await readAllRows((from, to) => adminMatchRows(supabase, organizationId).range(from, to));
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getAdminMatchesPage(organizationId: string, page: number, savedMatch?: string) {
  const supabase = await createSupabaseServerClient();
  const size = 20;
  const readPage = (number: number) => adminMatchRows(supabase, organizationId).range((number - 1) * size, number * size - 1);
  const [priorities, result, saved] = await Promise.all([
    getMatchPriorities(supabase, organizationId),
    readPage(page),
    savedMatch && isMatchId(savedMatch)
      ? supabase.from("matches").select("id").eq("organization_id", organizationId)
        .eq("id", savedMatch).eq("status", "finished").maybeSingle()
      : null
  ]);
  if (saved?.error) throw new Error(saved.error.message);
  const reset = page > 1 && (result.error?.code === "PGRST103" || (!result.error && !result.data.length));
  const rows = reset ? await readPage(1) : result;
  if (rows.error) throw new Error(rows.error.message);
  const total = rows.count ?? 0;
  return {
    ...priorities,
    cancelledCount: Math.max(0, total - priorities.draftsCount - priorities.confirmedCount - priorities.finishedCount),
    matches: rows.data,
    page: reset ? 1 : page,
    pages: Math.ceil(total / size),
    savedId: saved?.data?.id ?? null
  };
}

export async function getOrganizationAdminData(organizationId: string) {
  const supabase = await createSupabaseServerClient();

  const [{ data: adminsData, error: adminsError }, invitesData] = await Promise.all([
    readAllRows((from, to) => supabase
      .from("organization_admins")
      .select("id, admin_id, created_at, admins!organization_admins_admin_id_fkey(id, display_name)", { count: "exact" })
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)),
    fetchPendingInvitesForOrganization(supabase, organizationId)
  ]);

  if (adminsError) throw new Error(adminsError.message);

  const adminClient = createSupabaseAdminClient();
  const adminEmailsById = new Map<string, string>();
  if (adminClient) {
    const uniqueAdminIds = Array.from(
      new Set((adminsData ?? []).map((row) => row.admin_id).filter(Boolean))
    ) as string[];
    // Paralelizamos las llamadas a Auth API para evitar el patron N+1 serial.
    const resolved = await Promise.all(
      uniqueAdminIds.map(async (adminId) => {
        try {
          const { data } = await adminClient.auth.admin.getUserById(adminId);
          return [adminId, data?.user?.email?.toLowerCase() ?? null] as const;
        } catch {
          return [adminId, null] as const;
        }
      })
    );
    for (const [adminId, email] of resolved) {
      if (email) adminEmailsById.set(adminId, email);
    }
  }

  const admins = (adminsData ?? []).map((row) => {
    const relation = row.admins;
    const adminRow = Array.isArray(relation) ? relation[0] : relation;

    return {
      id: row.admin_id,
      displayName: adminRow?.display_name ?? "Admin",
      email: adminEmailsById.get(row.admin_id) ?? null,
      createdAt: row.created_at
    };
  });

  const pendingInvites = invitesData.map((row) => ({
    id: row.id,
    email: row.email,
    inviteToken: row.invite_token,
    expiresAt: row.expires_at ?? null,
    status: row.status,
    createdAt: row.created_at
  }));

  return {
    admins,
    pendingInvites
  };
}

export async function canArchiveGroupPlayers(organizationId: string) {
  noStore();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("can_archive_group_players", { p_organization_id: organizationId });
  if (error || typeof data !== "boolean") throw new Error("No pudimos consultar los permisos del plantel. Volvé a intentar.");
  return data;
}

export async function getAdminPlayers(organizationId: string) {
  noStore();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await readAllRows((from, to) => supabase
    .from("players")
    .select("*", { count: "exact" })
    .eq("organization_id", organizationId)
    .order("skill_level", { ascending: true })
    .order("display_order", { ascending: true })
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to));
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getSelectablePlayers(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await readAllRows((from, to) => supabase
    .from("players")
    .select("id, full_name, current_rating, initial_rank, skill_level, display_order, photo_path, photo_updated_at, preferred_position, secondary_position", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("active", true)
    .order("skill_level", { ascending: true })
    .order("display_order", { ascending: true })
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to));
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getAdminMatchDetails(matchId: string, organizationId: string) {
  const supabase = await createSupabaseServerClient();

  const { data: match, error: matchError } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (matchError) throw new Error(matchError.message);
  if (!match) return null;

  const [{ data: options, error: optionsError }, { data: result, error: resultError }] = await Promise.all([
    readAllRows((from, to) => supabase.from("team_options")
      .select("*", { count: "exact" }).eq("match_id", matchId)
      .order("option_number", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    supabase.from("match_result").select("*").eq("match_id", matchId).maybeSingle()
  ]);
  if (optionsError) throw new Error(optionsError.message);
  if (resultError) throw new Error(resultError.message);

  const optionIds = (options ?? []).map((option) => option.id);
  const [optionPlayers, safeOptionGuests] = await Promise.all([
    readRowsByIds(optionIds, (batch, from, to) => supabase
      .from("team_option_players")
      .select("team_option_id, player_id, team", { count: "exact" })
      .in("team_option_id", batch).order("id").range(from, to)),
    readRowsByIds(optionIds, (batch, from, to) => supabase
      .from("team_option_guests")
      .select("team_option_id, guest_id, team", { count: "exact" })
      .in("team_option_id", batch).order("id").range(from, to))
      .catch((error: unknown) => {
        if (error instanceof Error && isGuestSchemaMissing(error)) return [];
        throw error;
      })
  ]);
  const playerIds = Array.from(new Set((optionPlayers ?? []).map((row) => row.player_id)));
  const guestIds = Array.from(new Set(safeOptionGuests.map((row) => row.guest_id)));

  const [players, safeGuests] = await Promise.all([
    readRowsByIds(playerIds, (batch, from, to) => supabase
        .from("players")
        .select("id, full_name, current_rating, skill_level, photo_path, photo_updated_at, preferred_position, secondary_position", { count: "exact" })
        .eq("organization_id", organizationId)
        .in("id", batch).order("id").range(from, to)),
    readRowsByIds(guestIds, (batch, from, to) => supabase
        .from("match_guests")
        .select("id, guest_name, guest_rating", { count: "exact" })
        .eq("match_id", matchId)
        .in("id", batch).order("id").range(from, to))
      .catch((error: unknown) => {
        if (error instanceof Error && isGuestSchemaMissing(error)) return [];
        throw error;
      })
  ]);

  const playersById = new Map((players ?? []).map((player) => [player.id, player]));
  const guestsById = new Map(safeGuests.map((guest) => [guest.id, guest]));

  const optionsWithPlayers =
    options?.map((option) => {
      const memberPlayers = (optionPlayers ?? []).filter((player) => player.team_option_id === option.id);
      const memberGuests = safeOptionGuests.filter((guest) => guest.team_option_id === option.id);
      const teamAFromPlayers = memberPlayers
        .filter((member) => member.team === "A")
        .map((member) => playersById.get(member.player_id))
        .filter(notNull)
        .map((player) => ({ ...player, is_guest: false }));
      const teamAFromGuests = memberGuests
        .filter((member) => member.team === "A")
        .map((member) => guestsById.get(member.guest_id))
        .filter(notNull)
        .map((guest) => ({
          id: guest.id,
          full_name: guest.guest_name,
          current_rating: calculateGuestDisplayRating(guest.guest_rating),
          skill_level: parseGuestSkillLevelValue(guest.guest_rating),
          is_guest: true
        }));
      const teamBFromPlayers = memberPlayers
        .filter((member) => member.team === "B")
        .map((member) => playersById.get(member.player_id))
        .filter(notNull)
        .map((player) => ({ ...player, is_guest: false }));
      const teamBFromGuests = memberGuests
        .filter((member) => member.team === "B")
        .map((member) => guestsById.get(member.guest_id))
        .filter(notNull)
        .map((guest) => ({
          id: guest.id,
          full_name: guest.guest_name,
          current_rating: calculateGuestDisplayRating(guest.guest_rating),
          skill_level: parseGuestSkillLevelValue(guest.guest_rating),
          is_guest: true
        }));

      const teamA = [...teamAFromPlayers, ...teamAFromGuests];
      const teamB = [...teamBFromPlayers, ...teamBFromGuests];

      return {
        ...option,
        teamA,
        teamB
      };
    }) ?? [];

  return {
    match,
    options: optionsWithPlayers,
    result
  };
}

type OrgPlayersAggregate = {
  total: number;
  active: number;
  inactive: number;
};

type OrgMatchesAggregate = {
  total: number;
  draft: number;
  confirmed: number;
  finished: number;
  cancelled: number;
};

export type SuperAdminDashboardMetrics = {
  activation: ReturnType<typeof calculateGroupActivation>;
  referrals: ReturnType<typeof calculateReferralFunnel> | null;
  generatedAt: string;
  currentMonth: {
    label: string;
    timezone: string;
  };
  totals: {
    organizations: number;
    admins: number;
    orgAdminMemberships: number;
    pendingInvites: number;
    players: number;
    activePlayers: number;
    inactivePlayers: number;
    matches: number;
    draftMatches: number;
    confirmedMatches: number;
    finishedMatches: number;
    cancelledMatches: number;
    matchResults: number;
    matchGuests: number;
  };
  derived: {
    avgPlayersPerOrganization: number;
    avgMatchesPerOrganization: number;
    completionRatePercent: number;
    organizationsWithoutPlayers: number;
    organizationsWithoutAdmins: number;
  };
  last30Days: {
    organizationsCreated: number;
    playersCreated: number;
    matchesCreated: number;
    matchesFinished: number;
  };
  organizationsBreakdown: Array<{
    id: string;
    name: string;
    slug: string;
    players: number;
    activePlayers: number;
    matches: number;
    finishedMatches: number;
    admins: number;
    pendingInvites: number;
    createdAt: string;
  }>;
  topOrganizations: Array<{
    id: string;
    name: string;
    slug: string;
    players: number;
    activePlayers: number;
    matches: number;
    finishedMatches: number;
    admins: number;
    pendingInvites: number;
    createdAt: string;
  }>;
  recentAuditEvents: Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    eventType: string;
    actorAdminId: string | null;
    actorEmail: string | null;
    targetAdminId: string | null;
    targetEmail: string | null;
    entityType: string | null;
    entityId: string | null;
    details: unknown;
    createdAt: string;
  }>;
};

function isRecentDate(value: string | null | undefined, sinceDate: Date) {
  if (!value) return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed >= sinceDate;
}

function formatMetricNumber(value: number) {
  return Number(value.toFixed(2));
}

export async function getSuperAdminDashboardMetrics(): Promise<SuperAdminDashboardMetrics> {
  const supabase = await createSupabaseServerClient();
  const generatedAt = new Date().toISOString();
  const sinceDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    { data: organizations, error: organizationsError },
    { data: players, error: playersError },
    { data: matches, error: matchesError },
    { data: orgAdmins, error: orgAdminsError },
    { data: auditEvents, error: auditEventsError },
    pendingInvites,
    { count: adminsCount, error: adminsCountError },
    { count: resultsCount, error: resultsCountError },
    { count: guestsCount, error: guestsCountError },
    referralEvents
  ] = await Promise.all([
    readAllRows((from, to) => supabase.from("organizations").select("id, name, slug, created_at", { count: "exact" }).order("id").range(from, to)),
    readAllRows((from, to) => supabase.from("players").select("id, organization_id, active, created_at", { count: "exact" }).order("id").range(from, to)),
    readAllRows((from, to) => supabase.from("matches").select("id, organization_id, status, created_at, finished_at", { count: "exact" }).order("id").range(from, to)),
    readAllRows((from, to) => supabase.from("organization_admins").select("organization_id", { count: "exact" }).order("id").range(from, to)),
    supabase
      .from("organization_audit_events")
      .select("id, organization_id, event_type, actor_admin_id, actor_email, target_admin_id, target_email, entity_type, entity_id, details, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
    countPendingInvitesByOrganization(supabase),
    supabase.from("admins").select("id", { count: "exact", head: true }),
    supabase.from("match_result").select("id", { count: "exact", head: true }),
    supabase.from("match_guests").select("id", { count: "exact", head: true }),
    readAllRows((from, to) => supabase.from("analytics_events").select("event_name, source, entity_id, properties", { count: "exact" }).in("event_name", ["referral_visit", "admin_register_succeeded", "group_created"]).gte("created_at", sinceDate.toISOString()).order("id").range(from, to))
  ]);

  if (organizationsError) throw new Error(organizationsError.message);
  if (playersError) throw new Error(playersError.message);
  if (matchesError) throw new Error(matchesError.message);
  if (orgAdminsError) throw new Error(orgAdminsError.message);
  if (auditEventsError) throw new Error(auditEventsError.message);
  if (adminsCountError) throw new Error(adminsCountError.message);
  if (resultsCountError) throw new Error(resultsCountError.message);
  if (guestsCountError) throw new Error(guestsCountError.message);

  const safeOrganizations = organizations ?? [];
  const safePlayers = players ?? [];
  const safeMatches = matches ?? [];
  const safeOrgAdmins = orgAdmins ?? [];
  const safeAuditEvents = auditEvents ?? [];
  const safePendingInvites = pendingInvites;
  const organizationsById = new Map(safeOrganizations.map((organization) => [organization.id, organization]));

  const playersByOrg = new Map<string, OrgPlayersAggregate>();
  for (const player of safePlayers) {
    const current = playersByOrg.get(player.organization_id) ?? { total: 0, active: 0, inactive: 0 };
    current.total += 1;
    if (player.active) current.active += 1;
    else current.inactive += 1;
    playersByOrg.set(player.organization_id, current);
  }

  const matchesByOrg = new Map<string, OrgMatchesAggregate>();
  for (const match of safeMatches) {
    const current = matchesByOrg.get(match.organization_id) ?? {
      total: 0,
      draft: 0,
      confirmed: 0,
      finished: 0,
      cancelled: 0
    };

    current.total += 1;
    if (match.status === "draft") current.draft += 1;
    if (match.status === "confirmed") current.confirmed += 1;
    if (match.status === "finished") current.finished += 1;
    if (match.status === "cancelled") current.cancelled += 1;
    matchesByOrg.set(match.organization_id, current);
  }

  const adminsByOrg = new Map<string, number>();
  for (const relation of safeOrgAdmins) {
    adminsByOrg.set(relation.organization_id, (adminsByOrg.get(relation.organization_id) ?? 0) + 1);
  }

  const pendingInvitesByOrg = new Map<string, number>();
  for (const invite of safePendingInvites) {
    pendingInvitesByOrg.set(invite.organization_id, (pendingInvitesByOrg.get(invite.organization_id) ?? 0) + 1);
  }

  const currentMonthLabel = formatMonthLabel(new Date());

  const totalOrganizations = safeOrganizations.length;
  const totalPlayers = safePlayers.length;
  const totalActivePlayers = safePlayers.filter((player) => player.active).length;
  const totalInactivePlayers = totalPlayers - totalActivePlayers;

  const totalMatches = safeMatches.length;
  const totalDraftMatches = safeMatches.filter((match) => match.status === "draft").length;
  const totalConfirmedMatches = safeMatches.filter((match) => match.status === "confirmed").length;
  const totalFinishedMatches = safeMatches.filter((match) => match.status === "finished").length;
  const totalCancelledMatches = safeMatches.filter((match) => match.status === "cancelled").length;

  const organizationsWithoutPlayers = safeOrganizations.filter((organization) => {
    const orgPlayers = playersByOrg.get(organization.id);
    return !orgPlayers || orgPlayers.total === 0;
  }).length;

  const organizationsWithoutAdmins = safeOrganizations.filter((organization) => {
    const orgAdminsCount = adminsByOrg.get(organization.id) ?? 0;
    return orgAdminsCount === 0;
  }).length;

  const organizationsBreakdown = safeOrganizations
    .map((organization) => {
      const orgPlayers = playersByOrg.get(organization.id) ?? { total: 0, active: 0, inactive: 0 };
      const orgMatches = matchesByOrg.get(organization.id) ?? {
        total: 0,
        draft: 0,
        confirmed: 0,
        finished: 0,
        cancelled: 0
      };
      return {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        players: orgPlayers.total,
        activePlayers: orgPlayers.active,
        matches: orgMatches.total,
        finishedMatches: orgMatches.finished,
        admins: adminsByOrg.get(organization.id) ?? 0,
        pendingInvites: pendingInvitesByOrg.get(organization.id) ?? 0,
        createdAt: organization.created_at
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  const topOrganizations = [...organizationsBreakdown]
    .sort((a, b) => b.players - a.players || b.matches - a.matches || a.name.localeCompare(b.name, "es"))
    .slice(0, 10);
  const recentAuditEvents = safeAuditEvents.map((event) => {
    const organization = organizationsById.get(event.organization_id);

    return {
      id: event.id,
      organizationId: event.organization_id,
      organizationName: organization?.name ?? "Grupo eliminado",
      organizationSlug: organization?.slug ?? event.organization_id,
      eventType: event.event_type,
      actorAdminId: event.actor_admin_id ?? null,
      actorEmail: event.actor_email ?? null,
      targetAdminId: event.target_admin_id ?? null,
      targetEmail: event.target_email ?? null,
      entityType: event.entity_type ?? null,
      entityId: event.entity_id ?? null,
      details: event.details ?? {},
      createdAt: event.created_at
    };
  });

  return {
    activation: calculateGroupActivation(safeOrganizations, safeMatches, Date.parse(generatedAt)),
    referrals: referralEvents.error ? null : calculateReferralFunnel(referralEvents.data),
    generatedAt,
    currentMonth: {
      label: currentMonthLabel,
      timezone: BUSINESS_METRICS_TIME_ZONE
    },
    totals: {
      organizations: totalOrganizations,
      admins: adminsCount ?? 0,
      orgAdminMemberships: safeOrgAdmins.length,
      pendingInvites: safePendingInvites.length,
      players: totalPlayers,
      activePlayers: totalActivePlayers,
      inactivePlayers: totalInactivePlayers,
      matches: totalMatches,
      draftMatches: totalDraftMatches,
      confirmedMatches: totalConfirmedMatches,
      finishedMatches: totalFinishedMatches,
      cancelledMatches: totalCancelledMatches,
      matchResults: resultsCount ?? 0,
      matchGuests: guestsCount ?? 0
    },
    derived: {
      avgPlayersPerOrganization: totalOrganizations ? formatMetricNumber(totalPlayers / totalOrganizations) : 0,
      avgMatchesPerOrganization: totalOrganizations ? formatMetricNumber(totalMatches / totalOrganizations) : 0,
      completionRatePercent: totalMatches ? formatMetricNumber((totalFinishedMatches / totalMatches) * 100) : 0,
      organizationsWithoutPlayers,
      organizationsWithoutAdmins
    },
    last30Days: {
      organizationsCreated: safeOrganizations.filter((organization) => isRecentDate(organization.created_at, sinceDate))
        .length,
      playersCreated: safePlayers.filter((player) => isRecentDate(player.created_at, sinceDate)).length,
      matchesCreated: safeMatches.filter((match) => isRecentDate(match.created_at, sinceDate)).length,
      matchesFinished: safeMatches.filter((match) => match.status === "finished" && isRecentDate(match.finished_at, sinceDate)).length
    },
    organizationsBreakdown,
    topOrganizations,
    recentAuditEvents
  };
}
