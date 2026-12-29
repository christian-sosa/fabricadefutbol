import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createSupabaseServerClientMock, createSupabasePublicClientMock, cookiesMock, noStoreMock } = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
  createSupabasePublicClientMock: vi.fn(),
  cookiesMock: vi.fn(),
  noStoreMock: vi.fn()
}));
vi.mock("@/lib/supabase/public", () => ({ createSupabasePublicClient: createSupabasePublicClientMock }));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock
}));

vi.mock("next/cache", () => ({
  unstable_noStore: noStoreMock
}));

import { ACTIVE_ORG_COOKIE } from "@/lib/active-org";
import { readMatchFormation, toFormationPlayers } from "@/lib/domain/match-formation";
import {
  getHomeSummary,
  getMatchDetails,
  getMatchHistoryCardsPage,
  getPlayerDetails,
  getPlayersWithStats,
  getUpcomingConfirmedMatches,
  getViewerAdminOrganizations,
  resolvePublicOrganization
} from "@/lib/queries/public";
import { createFakeSupabase } from "../helpers/fake-supabase";

const ORG_ID = "org-1";

function buildPlayers() {
  return [
    {
      id: "player-1",
      organization_id: ORG_ID,
      full_name: "Arquero",
      initial_rank: 1,
      current_rating: 1200,
      active: true
    },
    {
      id: "player-2",
      organization_id: ORG_ID,
      full_name: "Defensor",
      initial_rank: 2,
      current_rating: 1140,
      active: true
    },
    {
      id: "player-3",
      organization_id: ORG_ID,
      full_name: "Volante",
      initial_rank: 3,
      current_rating: 1090,
      active: true
    },
    {
      id: "player-4",
      organization_id: ORG_ID,
      full_name: "Delantero",
      initial_rank: 4,
      current_rating: 1040,
      active: true
    },
    {
      id: "player-5",
      organization_id: ORG_ID,
      full_name: "Suplente",
      initial_rank: 5,
      current_rating: 980,
      active: false
    }
  ];
}

function buildOrganizations() {
  return [
    { id: "org-1", name: "Liga A", slug: "liga-a", is_public: true, is_listed: true, created_at: "2026-04-01T00:00:00.000Z" },
    { id: "org-2", name: "Liga B", slug: "liga-b", is_public: true, is_listed: true, created_at: "2026-04-02T00:00:00.000Z" }
  ];
}

describe("resolvePublicOrganization", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-19T12:00:00.000Z"));
    createSupabaseServerClientMock.mockReset();
    createSupabasePublicClientMock.mockReset();
    cookiesMock.mockReset();
    noStoreMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("prioriza el query param por encima de la cookie", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations()
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({
      get(name: string) {
        if (name === ACTIVE_ORG_COOKIE) {
          return { value: "liga-a" };
        }
        return undefined;
      }
    });

    const result = await resolvePublicOrganization("liga-b");

    expect(result.selectedOrganization?.slug).toBe("liga-b");
  });

  it("usa la cookie si no hay query param", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations()
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({
      get(name: string) {
        if (name === ACTIVE_ORG_COOKIE) {
          return { value: "liga-a" };
        }
        return undefined;
      }
    });

    const result = await resolvePublicOrganization(null);

    expect(result.selectedOrganization?.slug).toBe("liga-a");
  });

  it("pide elegir entre varios grupos si falta una selección válida", async () => {
    createSupabasePublicClientMock.mockReturnValue(createFakeSupabase({ organizations: buildOrganizations() }).client);
    cookiesMock.mockResolvedValue({ get: () => undefined });
    const initial = await resolvePublicOrganization();
    expect(initial.organizations).toHaveLength(2);
    expect(initial.selectedOrganization).toBeNull();
    cookiesMock.mockResolvedValue({ get: () => ({ value: "ya-no-existe" }) });
    expect((await resolvePublicOrganization()).selectedOrganization).toBeNull();
  });

  it("entra al único grupo listado si no hay selección previa", async () => {
    const fake = createFakeSupabase({
      organizations: [{ id: "org-1", name: "Liga A", slug: "liga-a", is_public: true, is_listed: true, created_at: "2026-04-01T00:00:00.000Z" }]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({
      get() {
        return undefined;
      }
    });

    const result = await resolvePublicOrganization(undefined);

    expect(result.selectedOrganization?.slug).toBe("liga-a");
  });

  it("devuelve solo las organizaciones administradas por el usuario, ordenadas por nombre", async () => {
    const fake = createFakeSupabase({
      authUser: {
        id: "admin-1",
        email: "admin@example.com"
      },
      organizations: [
        { id: "org-z", name: "Zulu", slug: "zulu", is_public: true, is_listed: true, created_at: "2026-04-01T00:00:00.000Z" },
        { id: "org-a", name: "Alpha", slug: "alpha", is_public: true, is_listed: true, created_at: "2026-04-02T00:00:00.000Z" },
        { id: "org-b", name: "Beta", slug: "beta", is_public: true, is_listed: true, created_at: "2026-04-03T00:00:00.000Z" }
      ],
      organization_admins: [
        { organization_id: "org-z", admin_id: "admin-1", created_by: "admin-1" },
        { organization_id: "org-a", admin_id: "admin-1", created_by: "admin-1" },
        { organization_id: "org-b", admin_id: "admin-2", created_by: "admin-2" }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const organizations = await getViewerAdminOrganizations();

    expect(organizations.map((organization) => organization.name)).toEqual(["Alpha", "Zulu"]);
  });

  it("devuelve vacio si no hay usuario autenticado al pedir organizaciones admin", async () => {
    const fake = createFakeSupabase({
      authUser: null,
      organizations: buildOrganizations(),
      organization_admins: [{ organization_id: "org-1", admin_id: "admin-1", created_by: "admin-1" }]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    await expect(getViewerAdminOrganizations()).resolves.toEqual([]);
  });

  it("resume correctamente el home publico de una organizacion", async () => {
    const fake = createFakeSupabase({
      players: buildPlayers(),
      matches: [
        {
          id: "match-finished",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-18T20:00:00.000Z",
          modality: "5v5",
          status: "finished"
        },
        {
          id: "match-upcoming",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-20T20:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        },
        {
          id: "match-past-confirmed",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-10T20:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const summary = await getHomeSummary(ORG_ID);

    expect(summary).toEqual({
      totalPlayers: 4,
      totalFinishedMatches: 1,
      upcomingMatches: [
        expect.objectContaining({
          id: "match-upcoming",
          status: "confirmed"
        })
      ],
      topPlayers: [
        expect.objectContaining({ id: "player-1", current_rating: 1000, matches_played: 0 }),
        expect.objectContaining({ id: "player-2", current_rating: 1000, matches_played: 0 }),
        expect.objectContaining({ id: "player-3", current_rating: 1000, matches_played: 0 }),
        expect.objectContaining({ id: "player-4", current_rating: 1000, matches_played: 0 })
      ]
    });
  });

  it("ordena el top del grupo con los mismos desempates y partidos de la temporada que ranking", async () => {
    const fake = createFakeSupabase({
      organization_seasons: [{ id: "annual", organization_id: ORG_ID, starts_at: "2026-01-01", ends_at: "2026-12-31", label: "2026" }],
      organization_season_player_ratings: [{ season_id: "annual", player_id: "player-lucas", current_rating: 1030 }, { season_id: "annual", player_id: "player-gonza", current_rating: 1030 }],
      players: [
        {
          id: "player-lucas",
          organization_id: ORG_ID,
          full_name: "LucasDias",
          initial_rank: 2,
          skill_level: 1,
          display_order: 2,
          current_rating: 1030,
          active: true
        },
        {
          id: "player-gonza",
          organization_id: ORG_ID,
          full_name: "GonzaMastro",
          initial_rank: 1,
          skill_level: 3,
          display_order: 1,
          current_rating: 1030,
          active: true
        }
      ],
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-18T20:00:00.000Z",
          modality: "5v5",
          status: "finished", season_id: "annual"
        },
        {
          id: "match-historical",
          organization_id: ORG_ID,
          scheduled_at: "2025-04-18T20:00:00.000Z",
          modality: "5v5",
          status: "finished", season_id: "previous"
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 10,
          rating_sum_b: 10,
          rating_diff: 0,
          created_by: "admin-1"
        },
        {
          id: "option-historical",
          match_id: "match-historical",
          is_confirmed: true
        }
      ],
      team_option_players: [
        { team_option_id: "option-1", player_id: "player-lucas", team: "A" },
        { team_option_id: "option-1", player_id: "player-gonza", team: "B" },
        { team_option_id: "option-historical", player_id: "player-lucas", team: "A" }
      ],
      match_result: [
        { match_id: "match-1", score_a: 1, score_b: 0, winner_team: "A", mvp_player_id: "player-gonza", created_by: "admin-1" },
        { match_id: "match-historical", score_a: 1, score_b: 0, winner_team: "A", mvp_player_id: "player-lucas", created_by: "admin-1" }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const summary = await getHomeSummary(ORG_ID);

    expect(summary.topPlayers.map((player) => player.id)).toEqual(["player-gonza", "player-lucas"]);
    expect(summary.topPlayers.map((player) => [player.current_rating, player.matches_played])).toEqual([[1030, 1], [1030, 1]]);
  });

  it("rebuilds the current-year top instead of reusing historical snapshot standings", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      players: [{ id: "player-lucas", organization_id: ORG_ID, full_name: "LucasDias", skill_level: 1, current_rating: 1030 }, { id: "player-gonza", organization_id: ORG_ID, full_name: "GonzaMastro", skill_level: 3, current_rating: 1030 }],
      organization_public_snapshots: [
        {
          organization_id: ORG_ID,
          summary: {
            totalPlayers: 2,
            totalFinishedMatches: 1,
            upcomingMatches: [],
            topPlayers: [
              {
                id: "player-gonza",
                full_name: "GonzaMastro",
                current_rating: 1030,
                matches_played: 4,
                initial_rank: 1
              },
              {
                id: "player-lucas",
                full_name: "LucasDias",
                current_rating: 1030,
                matches_played: 7,
                initial_rank: 2
              }
            ]
          },
          standings: [
            {
              playerId: "player-lucas",
              playerName: "LucasDias",
              currentRating: 1030,
              initialRank: 2,
              currentRank: 1,
              matchesPlayed: 1,
              wins: 1,
              draws: 0,
              losses: 0,
              winRate: 100,
              streak: "W1",
              recentResults: ["V"],
              goals: 0,
              assists: 0
            },
            {
              playerId: "player-gonza",
              playerName: "GonzaMastro",
              currentRating: 1030,
              initialRank: 1,
              currentRank: 2,
              matchesPlayed: 0,
              wins: 0,
              draws: 0,
              losses: 0,
              winRate: 0,
              streak: "-",
              recentResults: [],
              goals: 0,
              assists: 0
            }
          ],
          match_history: []
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const summary = await getHomeSummary(ORG_ID);

    expect(summary.totalPlayers).toBe(2);
    // This count exists only in the accepted snapshot; the live fixture is empty.
    expect(summary.totalFinishedMatches).toBe(1);
    expect(summary.topPlayers.map((player) => [player.id, player.current_rating, player.matches_played])).toEqual([["player-lucas", 1000, 0], ["player-gonza", 1000, 0]]);
  });

  it("recalcula el acumulado cuando el snapshot todavia no tiene la forma reciente", async () => {
    const fake = createFakeSupabase({
      organization_public_snapshots: [
        {
          organization_id: ORG_ID,
          standings: [
            {
              playerId: "player-1",
              playerName: "Arquero",
              currentRating: 1200,
              initialRank: 1,
              currentRank: 1,
              matchesPlayed: 99,
              wins: 99,
              draws: 0,
              losses: 0,
              winRate: 100,
              streak: "W99",
              goals: 0,
              assists: 0
            }
          ]
        }
      ],
      players: buildPlayers(),
      matches: [
        {
          id: "match-live",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-18T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        }
      ],
      team_options: [
        {
          id: "option-live",
          match_id: "match-live",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-live", player_id: "player-1", team: "A" },
        { team_option_id: "option-live", player_id: "player-2", team: "B" }
      ],
      match_result: [
        {
          match_id: "match-live",
          score_a: 2,
          score_b: 1,
          winner_team: "A",
          created_by: "admin-1"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const standings = await getPlayersWithStats(ORG_ID, { season: "all" });

    expect(standings.find((player) => player.playerId === "player-1")).toEqual(
      expect.objectContaining({ matchesPlayed: 1, recentResults: ["V"] })
    );
    expect(standings.find((player) => player.playerId === "player-2")?.recentResults).toEqual(["D"]);
  });

  it("uses current injury state when the cached snapshot has outdated injury flags", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      players: buildPlayers().map((player) => ({ ...player, is_injured: player.id === "player-1" })),
      organization_public_snapshots: [{ organization_id: ORG_ID, standings: [
        { playerId: "player-1", playerName: "Arquero", currentRank: 1, currentRating: 1200, matchesPlayed: 1,
          recentResults: ["V"], isInjured: false, isAbsent: true, lastPlayedAt: "2026-01-01T21:00:00Z", matchesSinceLastPlayed: 6 },
        { playerId: "player-2", playerName: "Defensor", currentRank: 2, currentRating: 1140, matchesPlayed: 1,
          recentResults: ["V"], isInjured: true, isAbsent: false, lastPlayedAt: "2026-01-01T21:00:00Z", matchesSinceLastPlayed: 6 }
      ] }]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    const standings = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(standings[0]).toMatchObject({ playerId: "player-1", isInjured: true, isAbsent: false, currentRating: 1200, matchesPlayed: 1 });
    expect(standings[1]).toMatchObject({ playerId: "player-2", isInjured: false, isAbsent: true, currentRating: 1140 });
  });

  it("recalculates snapshot absence as the calendar advances without new matches", async () => {
    const players = buildPlayers().map((player) => ({
      ...player,
      created_at: "2026-04-19T02:00:00Z", // A player without a debut is inactive from the day of registration.
      is_injured: player.id === "player-4"
    }));
    vi.setSystemTime(new Date("2026-04-19T02:59:59Z"));
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      players,
      organization_public_snapshots: [{ organization_id: ORG_ID, standings: players.filter((player) => player.active).map((player) => ({
        playerId: player.id, playerName: player.full_name, currentRating: player.current_rating,
        matchesPlayed: player.id === "player-2" ? 0 : 1, recentResults: [], isInjured: false,
        // An old snapshot can contain the previous five-match rule or an older date.
        isAbsent: player.id === "player-3",
        lastPlayedAt: player.id === "player-2" ? null : player.id === "player-3" ? "2026-04-18T21:00:00Z" : "2026-03-19T01:00:00Z",
        matchesSinceLastPlayed: player.id === "player-3" ? 7 : 0
      })) }]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    vi.setSystemTime(new Date("2026-04-19T02:59:59Z"));
    const before = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(before.map((player) => player.isAbsent)).toEqual([false, true, false, false]);

    vi.setSystemTime(new Date("2026-04-19T03:00:00Z"));
    const after = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(after.map((player) => player.isAbsent)).toEqual([true, true, false, false]);
    expect(after.find((player) => player.playerId === "player-4")).toMatchObject({ isInjured: true, isAbsent: false });
    expect(after.map((player) => player.currentRating)).toEqual(before.map((player) => player.currentRating));

    await fake.client.from("players").update({ is_injured: false }).eq("id", "player-4");
    const recovered = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(recovered.find((player) => player.playerId === "player-4")).toMatchObject({ isInjured: false, isAbsent: true });
    expect(recovered.map((player) => player.currentRating)).toEqual(before.map((player) => player.currentRating));
  });

  it("excluye confirmados vencidos usando la hora de cancha, no UTC del servidor", async () => {
    vi.setSystemTime(new Date("2026-04-27T21:00:00.000Z")); // 18:00 en Argentina.
    const fake = createFakeSupabase({
      matches: [
        {
          id: "match-tonight",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-27T20:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        },
        {
          id: "match-overdue",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-27T17:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const summary = await getHomeSummary(ORG_ID);

    expect(summary.upcomingMatches.map((match) => match.id)).toEqual(["match-tonight"]);
  });

  it("no devuelve confirmados vencidos en la pagina publica de proximos", async () => {
    const fake = createFakeSupabase({
      matches: [
        {
          id: "match-upcoming",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-20T20:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        },
        {
          id: "match-past-confirmed",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-10T20:00:00.000Z",
          modality: "5v5",
          status: "confirmed"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const matches = await getUpcomingConfirmedMatches(ORG_ID);

    expect(matches.map((match) => match.match.id)).toEqual(["match-upcoming"]);
  });

  it("pagina el historial de partidos y normaliza score y ganador", async () => {
    const fake = createFakeSupabase({
      matches: [
        {
          id: "match-cancelled",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-19T21:00:00.000Z",
          modality: "5v5",
          status: "cancelled"
        },
        {
          id: "match-finished-2",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-18T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        },
        {
          id: "match-finished-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-17T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        },
        {
          id: "match-draft",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-16T21:00:00.000Z",
          modality: "5v5",
          status: "draft"
        }
      ],
      team_options: [
        {
          id: "option-2",
          match_id: "match-finished-2",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 19,
          rating_diff: 1,
          created_by: "admin-1"
        },
        {
          id: "option-1",
          match_id: "match-finished-1",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 19,
          rating_sum_b: 19,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-2", player_id: "player-1", team: "A" },
        { team_option_id: "option-2", player_id: "player-2", team: "B" },
        { team_option_id: "option-1", player_id: "player-3", team: "A" },
        { team_option_id: "option-1", player_id: "player-4", team: "B" }
      ],
      match_result: [
        { match_id: "match-finished-2", score_a: 3, score_b: 1, winner_team: "A", created_by: "admin-1" },
        { match_id: "match-finished-1", score_a: 2, score_b: 2, winner_team: null, created_by: "admin-1" }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const firstPage = await getMatchHistoryCardsPage(ORG_ID, { page: 1, pageSize: 2, season: "all" });
    const secondPage = await getMatchHistoryCardsPage(ORG_ID, { page: 2, pageSize: 2, season: "all" });

    expect(firstPage.matches).toEqual([
      expect.objectContaining({
        id: "match-cancelled",
        status: "cancelled",
        scoreA: null,
        scoreB: null
      }),
      expect.objectContaining({
        id: "match-finished-2",
        status: "finished",
        scoreA: 3,
        scoreB: 1,
        winnerTeam: "A"
      })
    ]);
    expect(firstPage.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalCount: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false
    });
    expect(secondPage.matches.map((match) => match.id)).toEqual(["match-finished-1"]);
    expect(secondPage.pagination.hasPreviousPage).toBe(true);
  });

  it("filtra ranking e historial por temporada sin usar el acumulado visible", async () => {
    const fake = createFakeSupabase({
      players: [
        {
          id: "player-1",
          organization_id: ORG_ID,
          full_name: "Acumulado Alto",
          initial_rank: 1,
          skill_level: 2,
          display_order: 1,
          current_rating: 1300,
          active: true
        },
        {
          id: "player-2",
          organization_id: ORG_ID,
          full_name: "Temporada Alto",
          initial_rank: 2,
          skill_level: 2,
          display_order: 2,
          current_rating: 990,
          active: true
        }
      ],
      organization_seasons: [
        {
          id: "season-current",
          organization_id: ORG_ID,
          label: "Temporada actual",
          duration_months: 6,
          starts_at: "2026-01-01",
          ends_at: "2026-07-01",
          status: "active"
        },
        {
          id: "season-old",
          organization_id: ORG_ID,
          label: "Temporada vieja",
          duration_months: 6,
          starts_at: "2025-07-01",
          ends_at: "2026-01-01",
          status: "closed"
        }
      ],
      organization_season_player_ratings: [
        {
          season_id: "season-current",
          organization_id: ORG_ID,
          player_id: "player-1",
          current_rating: 1000
        },
        {
          season_id: "season-current",
          organization_id: ORG_ID,
          player_id: "player-2",
          current_rating: 1000
        }
      ],
      matches: [
        {
          id: "match-current",
          organization_id: ORG_ID,
          season_id: "season-current",
          scheduled_at: "2026-04-18T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        },
        {
          id: "match-old",
          organization_id: ORG_ID,
          season_id: "season-old",
          scheduled_at: "2025-10-18T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        }
      ],
      team_options: [
        {
          id: "option-current",
          match_id: "match-current",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        },
        {
          id: "option-old",
          match_id: "match-old",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-current", player_id: "player-2", team: "A" },
        { team_option_id: "option-old", player_id: "player-1", team: "A" }
      ],
      match_result: [
        {
          match_id: "match-current",
          score_a: 1,
          score_b: 0,
          winner_team: "A",
          mvp_player_id: "player-2",
          created_by: "admin-1"
        },
        {
          match_id: "match-old",
          score_a: 2,
          score_b: 0,
          winner_team: "A",
          mvp_player_id: "player-1",
          created_by: "admin-1"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const standings = await getPlayersWithStats(ORG_ID, { season: "season-current" });
    const oldStandings = await getPlayersWithStats(ORG_ID, { season: "season-old" });
    const allStandings = await getPlayersWithStats(ORG_ID, { season: "all" });
    const history = await getMatchHistoryCardsPage(ORG_ID, { page: 1, pageSize: 10, season: "season-current" });
    const allHistory = await getMatchHistoryCardsPage(ORG_ID, { page: 1, pageSize: 10, season: "all" });

    expect(
      standings.map((player) => [
        player.playerId,
        player.currentRating,
        player.matchesPlayed,
        player.mvpCount,
        player.recentResults
      ])
    ).toEqual([
      ["player-2", 1000, 1, 1, ["V"]],
      ["player-1", 1000, 0, 0, []]
    ]);
    expect(oldStandings.map((player) => [player.playerId, player.mvpCount])).toEqual([["player-1", 1], ["player-2", 0]]);
    for (const rows of [standings, oldStandings, allStandings]) {
      expect(rows.find((player) => player.playerId === "player-1")).toMatchObject({
        lastPlayedAt: "2025-10-18T21:00:00.000Z", matchesSinceLastPlayed: 1, isAbsent: true, isInjured: false
      });
      expect(rows.find((player) => player.playerId === "player-2")).toMatchObject({
        lastPlayedAt: "2026-04-18T21:00:00.000Z", matchesSinceLastPlayed: 0
      });
    }
    expect(allStandings.map((player) => [player.playerId, player.mvpCount])).toEqual([["player-1", 1], ["player-2", 1]]);
    expect(history.matches.map((match) => match.id)).toEqual(["match-current"]);
    expect(allHistory.matches.map((match) => match.id)).toEqual(["match-current", "match-old"]);
  });

  it("mezcla jugadores e invitados en proximos partidos y ordena invitados por nivel equivalente", async () => {
    const fake = createFakeSupabase({
      players: buildPlayers(),
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-21T21:00:00.000Z",
          modality: "5v5",
          status: "confirmed",
          confirmed_option_id: "option-1"
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-1", player_id: "player-1", team: "A" },
        { team_option_id: "option-1", player_id: "player-4", team: "A" },
        { team_option_id: "option-1", player_id: "player-2", team: "B" },
        { team_option_id: "option-1", player_id: "player-3", team: "B" }
      ],
      match_guests: [
        { id: "guest-1", match_id: "match-1", guest_name: "Invitado Top", guest_rating: 0.5 },
        { id: "guest-2", match_id: "match-1", guest_name: "Invitado Bajo", guest_rating: 5 }
      ],
      team_option_guests: [
        { team_option_id: "option-1", guest_id: "guest-1", team: "A" },
        { team_option_id: "option-1", guest_id: "guest-2", team: "B" }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const matches = await getUpcomingConfirmedMatches(ORG_ID);

    expect(matches).toHaveLength(1);
    expect(matches[0]?.teamAPlayers.map((player) => player.full_name)).toEqual([
      "Arquero",
      "Invitado Top",
      "Delantero"
    ]);
    expect(matches[0]?.teamBPlayers.map((player) => player.full_name)).toEqual([
      "Defensor",
      "Volante",
      "Invitado Bajo"
    ]);
    expect(matches[0]?.teamAPlayers[1]).toEqual(
      expect.objectContaining({
        is_guest: true
      })
    );
  });

  it("tolera la falta del schema de invitados en proximos partidos y sigue mostrando jugadores", async () => {
    const fake = createFakeSupabase({
      players: buildPlayers(),
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-21T21:00:00.000Z",
          modality: "5v5",
          status: "confirmed",
          confirmed_option_id: "option-1"
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-1", player_id: "player-1", team: "A" },
        { team_option_id: "option-1", player_id: "player-2", team: "B" }
      ],
      queryFailures: {
        team_option_guests: {
          select: 'relation "team_option_guests" does not exist'
        },
        match_guests: {
          select: 'relation "match_guests" does not exist'
        }
      }
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const matches = await getUpcomingConfirmedMatches(ORG_ID);

    expect(matches).toHaveLength(1);
    expect(matches[0]?.teamAPlayers).toEqual([
      expect.objectContaining({ full_name: "Arquero", is_guest: false })
    ]);
    expect(matches[0]?.teamBPlayers).toEqual([
      expect.objectContaining({ full_name: "Defensor", is_guest: false })
    ]);
  });

  it("resuelve el detalle de un partido publico con invitados y resultado", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      players: buildPlayers(),
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-21T21:00:00.000Z",
          modality: "5v5",
          status: "finished",
          confirmed_option_id: "option-1"
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          is_confirmed: true,
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0,
          created_by: "admin-1"
        }
      ],
      team_option_players: [
        { team_option_id: "option-1", player_id: "player-1", team: "A" },
        { team_option_id: "option-1", player_id: "player-2", team: "B" }
      ],
      match_guests: [{ id: "guest-1", match_id: "match-1", guest_name: "Invitado", guest_rating: 1110 }],
      team_option_guests: [{ team_option_id: "option-1", guest_id: "guest-1", team: "A" }],
      match_result: [{ match_id: "match-1", score_a: 2, score_b: 1, winner_team: "A", created_by: "admin-1" }]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const details = await getMatchDetails("match-1", "liga-a");

    expect(details?.result).toEqual(
      expect.objectContaining({
        score_a: 2,
        score_b: 1,
        winner_team: "A"
      })
    );
    expect(details?.teamAPlayers.map((player) => player.full_name)).toEqual(["Arquero", "Invitado"]);
    expect(details?.teamAPlayers[1]).toEqual(
      expect.objectContaining({
        is_guest: true
      })
    );
    expect(details?.teamBPlayers.map((player) => player.full_name)).toEqual(["Defensor"]);
  });

  it("conserva los puestos del acta final al archivar y recupera el historial al restaurar al mismo jugador", async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `p${index + 1}`);
    const team = (players: string[]) => ({
      formationId: "2-2",
      slots: ["gk", "line-0-0", "line-0-1", "line-1-0", "line-1-1"].map((slotId, index) => ({
        slotId, participantId: `player:${players[index]}`
      }))
    });
    const formation = { teamA: team(ids.slice(0, 5)), teamB: team(ids.slice(5)) };
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      // La vista pública ya no devuelve p1. Para p6 simulamos una fila marcada como inactiva.
      players: ids.slice(1).map((id, index) => ({
        id, organization_id: ORG_ID, full_name: `Actual ${id}`, active: id !== "p6", initial_rank: index + 1,
        current_rating: 1210, photo_path: "actual.webp", photo_updated_at: "2026-04-10T00:00:00Z"
      })),
      matches: [{
        id: "played", organization_id: ORG_ID, scheduled_at: "2026-04-01T20:00:00Z",
        status: "finished", modality: "5v5", confirmed_option_id: "final",
        goalkeeper_player_ids: ["p1", "p6"], formation_data: formation,
        lineup_snapshot: [
          { participantId: "player:p1", source: "player", fullName: "Ana del acta", team: "A", penalized: false },
          { participantId: "player:p6", source: "player", fullName: "Otra fila", team: "OUT", penalized: false }
        ]
      }],
      team_option_players: ids.map((player_id, index) => ({ id: `slot-${index}`, team_option_id: "final", player_id, team: index < 5 ? "A" : "B" })),
      match_result: [{ match_id: "played", score_a: 1, score_b: 2, winner_team: "B", mvp_player_id: "p6", mvp_display_name: "Luz" }]
    });
    createSupabasePublicClientMock.mockReturnValue(fake.client);

    const details = await getMatchDetails("played", "liga-a");
    expect(details?.teamAPlayers[0]).toMatchObject({
      id: "p1", full_name: "Ana del acta", is_guest: false, photo_path: null, photo_updated_at: null, current_rating: null
    });
    expect(details?.teamBPlayers[0]).toMatchObject({
      id: "p6", full_name: "Jugador archivado", is_guest: false, photo_path: null, photo_updated_at: null, current_rating: null
    });
    expect(details?.result).toMatchObject({ score_a: 1, score_b: 2, winner_team: "B", mvp_display_name: "Luz" });
    expect(readMatchFormation(details!.match.formation_data, details!.match.modality, {
      teamA: toFormationPlayers(details!.teamAPlayers, details!.match.goalkeeper_player_ids),
      teamB: toFormationPlayers(details!.teamBPlayers, details!.match.goalkeeper_player_ids)
    })).toEqual(formation);
    await expect(getPlayerDetails("p6")).resolves.toBeNull();
    expect((await getPlayersWithStats(ORG_ID, { season: "all" })).some((row) => row.playerId === "p6")).toBe(false);
    expect(createSupabaseServerClientMock).not.toHaveBeenCalled();

    await fake.client.from("players").update({ active: true }).eq("id", "p6");
    const restored = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(restored.find((row) => row.playerId === "p6")).toMatchObject({ currentRating: 1210, matchesPlayed: 1, wins: 1, mvpCount: 1 });
    expect((await getMatchDetails("played"))?.teamBPlayers.find((row) => row.id === "p6"))
      .toMatchObject({ full_name: "Actual p6", photo_path: "actual.webp", current_rating: 1210 });
  });

  it.each(["finished", "confirmed"] as const)("solo completa las bajas del banco al finalizar el partido (%s)", async (status) => {
    const fake = createFakeSupabase({
      players: buildPlayers(),
      matches: [{ id: "bench", organization_id: ORG_ID, modality: "9v9", status, confirmed_option_id: "lineup" }],
      match_players: [{ id: "bench-entry", match_id: "bench", player_id: "player-5", is_substitute: true, substitute_team: "A" }],
      team_option_players: [{ team_option_id: "lineup", player_id: "missing", team: "A" }]
    });
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    const details = await getMatchDetails("bench");
    if (status === "finished") {
      expect(details?.teamAPlayers).toMatchObject([{ id: "missing", full_name: "Jugador archivado" }]);
      expect(details?.substitutes).toMatchObject([{ id: "player-5", full_name: "Jugador archivado", team: "A", photo_path: null }]);
    } else {
      expect(details?.teamAPlayers).toEqual([]);
      expect(details?.substitutes).toEqual([]);
    }
  });

  it.each(["9v9", "10v10", "11v11"] as const)("muestra banco %s sin duplicar ni quitar suplentes que ya integran los equipos", async (modality) => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations(), players: buildPlayers(),
      matches: [{ id: "match-bench", organization_id: ORG_ID, scheduled_at: "2026-04-21T21:00:00.000Z", modality, status: "confirmed", confirmed_option_id: "option-bench" }],
      team_options: [{ id: "option-bench", match_id: "match-bench", is_confirmed: true }],
      match_players: [
        { id: "mp-1", match_id: "match-bench", player_id: "player-1", is_substitute: true, substitute_team: "A" },
        { id: "mp-2", match_id: "match-bench", player_id: "player-2", is_substitute: true, substitute_team: null }
      ],
      team_option_players: [{ team_option_id: "option-bench", player_id: "player-1", team: "A" }],
      match_guests: [
        { id: "guest-on-team", match_id: "match-bench", guest_name: "Ya jugó", guest_rating: 2, is_substitute: true, substitute_team: "B" },
        { id: "guest-bench", match_id: "match-bench", guest_name: "En el banco", guest_rating: 3, is_substitute: true, substitute_team: "A" }
      ],
      team_option_guests: [{ team_option_id: "option-bench", guest_id: "guest-on-team", team: "B" }]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    const details = await getMatchDetails("match-bench", "liga-a");
    expect(details?.teamAPlayers.map((player) => player.id)).toEqual(["player-1"]);
    expect(details?.teamBPlayers.map((player) => player.full_name)).toEqual(["Ya jugó"]);
    expect(details?.substitutes).toEqual([
      expect.objectContaining({ id: "player-2", team: null, is_guest: false }),
      expect.objectContaining({ id: "guest-guest-bench", team: "A", is_guest: true })
    ]);
    const upcoming = await getUpcomingConfirmedMatches(ORG_ID);
    expect(upcoming[0]?.substitutes).toEqual(details?.substitutes);
    expect(upcoming[0]?.teamAPlayers.map((player) => player.id)).toEqual(["player-1"]);
    expect(upcoming[0]?.teamBPlayers.map((player) => player.full_name)).toEqual(["Ya jugó"]);
  });

  it("calcula estadisticas publicas por jugador a partir de partidos finalizados", async () => {
    const fake = createFakeSupabase({
      players: buildPlayers(),
      matches: [
        {
          id: "match-older",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-10T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        },
        {
          id: "match-newer",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-15T21:00:00.000Z",
          modality: "5v5",
          status: "finished"
        }
      ],
      team_options: [
        {
          id: "option-older",
          match_id: "match-older",
          option_number: 1,
          is_confirmed: true,
          created_by: "admin-1",
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0
        },
        {
          id: "option-newer",
          match_id: "match-newer",
          option_number: 1,
          is_confirmed: true,
          created_by: "admin-1",
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0
        }
      ],
      team_option_players: [
        { team_option_id: "option-older", player_id: "player-1", team: "A" },
        { team_option_id: "option-older", player_id: "player-2", team: "A" },
        { team_option_id: "option-older", player_id: "player-3", team: "B" },
        { team_option_id: "option-older", player_id: "player-4", team: "B" },
        { team_option_id: "option-newer", player_id: "player-1", team: "A" },
        { team_option_id: "option-newer", player_id: "player-3", team: "A" },
        { team_option_id: "option-newer", player_id: "player-2", team: "B" },
        { team_option_id: "option-newer", player_id: "player-4", team: "B" }
      ],
      match_result: [
        { match_id: "match-older", score_a: 2, score_b: 0, winner_team: "A", created_by: "admin-1" },
        { match_id: "match-newer", score_a: 1, score_b: 1, winner_team: "DRAW", created_by: "admin-1" }
      ],
      match_player_stats: [
        { match_id: "match-older", player_id: "player-1", goals: 1, assists: 1 },
        { match_id: "match-older", player_id: "player-2", goals: 1, assists: 0 },
        { match_id: "match-newer", player_id: "player-1", goals: 0, assists: 1 },
        { match_id: "match-newer", player_id: "player-3", goals: 1, assists: 0 }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const stats = await getPlayersWithStats(ORG_ID, { season: "all" });

    expect(stats[0]).toEqual(
      expect.objectContaining({
        playerId: "player-1",
        matchesPlayed: 2,
        wins: 1,
        draws: 1,
        losses: 0,
        streak: "D1",
        goals: 1,
        assists: 2
      })
    );
    expect(stats[1]).toEqual(
      expect.objectContaining({
        playerId: "player-2",
        matchesPlayed: 2,
        wins: 1,
        draws: 1,
        losses: 0
      })
    );
    expect(stats.find((player) => player.playerId === "player-4")).toEqual(
      expect.objectContaining({
        matchesPlayed: 2,
        wins: 0,
        draws: 1,
        losses: 1,
        streak: "D1"
      })
    );
  });

  it("resuelve el detalle publico de un jugador con stats e historial de rating", async () => {
    const fake = createFakeSupabase({
      organization_seasons: [{ id: "annual", organization_id: ORG_ID, starts_at: "2026-01-01", ends_at: "2026-12-31", label: "2026" }],
      organization_season_player_ratings: [{ season_id: "annual", player_id: "player-1", current_rating: 1200 }],
      players: buildPlayers(),
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          scheduled_at: "2026-04-10T21:00:00.000Z",
          modality: "5v5",
          status: "finished", season_id: "annual"
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          is_confirmed: true,
          created_by: "admin-1",
          rating_sum_a: 20,
          rating_sum_b: 20,
          rating_diff: 0
        }
      ],
      team_option_players: [
        { team_option_id: "option-1", player_id: "player-1", team: "A" },
        { team_option_id: "option-1", player_id: "player-2", team: "A" },
        { team_option_id: "option-1", player_id: "player-3", team: "B" },
        { team_option_id: "option-1", player_id: "player-4", team: "B" }
      ],
      match_result: [{ match_id: "match-1", score_a: 2, score_b: 1, winner_team: "A", created_by: "admin-1" }],
      match_player_stats: [{ match_id: "match-1", player_id: "player-1", goals: 2, assists: 0 }],
      rating_history: [
        {
          id: "history-1",
          match_id: "match-1",
          player_id: "player-1",
          rating_before: 1180,
          rating_after: 1200,
          delta: 20,
          created_at: "2026-04-11T10:00:00.000Z"
        },
        {
          id: "history-2",
          match_id: "match-0",
          player_id: "player-1",
          rating_before: 1160,
          rating_after: 1180,
          delta: 20,
          created_at: "2026-04-01T10:00:00.000Z"
        }
      ]
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    const details = await getPlayerDetails("player-1");

    expect(details?.player).toEqual(expect.objectContaining({ id: "player-1", full_name: "Arquero" }));
    expect(details?.playerStats).toEqual(
      expect.objectContaining({
        playerId: "player-1",
        matchesPlayed: 1,
        wins: 1,
        goals: 2
      })
    );
    expect(details?.ratingHistory).toEqual([
      expect.objectContaining({ id: "history-1", rating_after: 1200 }),
      expect.objectContaining({ id: "history-2", rating_after: 1180 })
    ]);
  });

  it("devuelve null en detalle de jugador si la organizacion publica no coincide", async () => {
    const fake = createFakeSupabase({
      organizations: buildOrganizations(),
      players: buildPlayers()
    });

    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    createSupabasePublicClientMock.mockReturnValue(fake.client);
    cookiesMock.mockResolvedValue({ get: () => undefined });

    await expect(getPlayerDetails("player-1", "liga-b")).resolves.toBeNull();
  });
});


describe("large group history", () => {
  it("counts more than 1000 matches and 2000 participants despite the API row cap", async () => {
    const count = 1205;
    const matches = Array.from({ length: count }, (_, i) => ({ id: `long-match-${i}`, organization_id: ORG_ID,
      status: "finished", modality: "5v5", scheduled_at: new Date(Date.UTC(2020, 0, 1 + i)).toISOString(), confirmed_option_id: `long-option-${i}` }));
    const fake = createFakeSupabase({ organizations: buildOrganizations(), players: buildPlayers().slice(0, 2), matches,
      team_options: matches.map((m, i) => ({ id: `long-option-${i}`, match_id: m.id, is_confirmed: true, option_number: 1 })),
      team_option_players: matches.flatMap((_, i) => [
        { id: `member-a-${i}`, team_option_id: `long-option-${i}`, player_id: "player-1", team: "A" },
        { id: `member-b-${i}`, team_option_id: `long-option-${i}`, player_id: "player-2", team: "B" }
      ]),
      match_result: matches.map((m) => ({ match_id: m.id, score_a: 1, score_b: 0, winner_team: "A", mvp_player_id: "player-1" })),
      match_player_stats: matches.map((m) => ({ match_id: m.id, player_id: "player-1", goals: 1, assists: 0 }))
    });
    const cappedClient = { ...fake.client, from: (table: Parameters<typeof fake.client.from>[0]) => {
      const query = fake.client.from(table);
      const originalThen = query.then.bind(query);
      Object.defineProperty(query, "then", { value: (resolve: (result: unknown) => unknown, reject: (error: unknown) => unknown) =>
        originalThen((result) => resolve({ ...result, data: Array.isArray(result.data) ? result.data.slice(0, 1000) : result.data }), reject)
      });
      return query;
    } };
    createSupabaseServerClientMock.mockResolvedValue(cappedClient);
    createSupabasePublicClientMock.mockReturnValue(cappedClient);
    const standings = await getPlayersWithStats(ORG_ID, { season: "all" });
    expect(standings.find((p) => p.playerId === "player-1")).toMatchObject({ matchesPlayed: count, wins: count, goals: count, mvpCount: count });
    expect(standings.find((p) => p.playerId === "player-2")).toMatchObject({ matchesPlayed: count, losses: count });
  });
});
