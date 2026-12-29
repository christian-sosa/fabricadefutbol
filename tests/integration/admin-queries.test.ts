import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/types/database";

const { createSupabaseServerClientMock } = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn()
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock
}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => null }));

import { getAdminDashboardData, getAdminMatchDetails, getAdminMatches, getAdminMatchesPage, getAdminPlayers, getOrganizationAdminData, getSelectablePlayers } from "@/lib/queries/admin";
import { createFakeSupabase } from "../helpers/fake-supabase";

const ORG_ID = "org-1";

describe("admin player queries", () => {
  beforeEach(() => {
    createSupabaseServerClientMock.mockReset();
  });

  it("ordena la planilla por nivel y usa display_order solo como desempate", async () => {
    const fake = createFakeSupabase({
      players: [
        {
          id: "player-level-3",
          organization_id: ORG_ID,
          full_name: "Nivel Tres",
          initial_rank: 1,
          skill_level: 3,
          display_order: 1
        },
        {
          id: "player-level-2",
          organization_id: ORG_ID,
          full_name: "Nivel Dos",
          initial_rank: 2,
          skill_level: 2,
          display_order: 9
        },
        {
          id: "player-level-1",
          organization_id: ORG_ID,
          full_name: "Nivel Uno",
          initial_rank: 3,
          skill_level: 1,
          display_order: 8
        }
      ]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);

    const players = await getAdminPlayers(ORG_ID);

    expect(players.map((player) => player.id)).toEqual([
      "player-level-1",
      "player-level-2",
      "player-level-3"
    ]);
  });

  it("ordena los convocables con el mismo criterio que la planilla admin", async () => {
    const fake = createFakeSupabase({
      players: [
        {
          id: "player-inactive",
          organization_id: ORG_ID,
          full_name: "Inactivo",
          initial_rank: 1,
          skill_level: 1,
          display_order: 1,
          active: false
        },
        {
          id: "player-level-4",
          organization_id: ORG_ID,
          full_name: "Nivel Cuatro",
          initial_rank: 2,
          skill_level: 4,
          display_order: 1
        },
        {
          id: "player-level-2",
          organization_id: ORG_ID,
          full_name: "Nivel Dos",
          initial_rank: 3,
          skill_level: 2,
          display_order: 10,
          preferred_position: "DEF",
          secondary_position: "MID"
        }
      ]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);

    const players = await getSelectablePlayers(ORG_ID);

    expect(players.map((player) => player.id)).toEqual(["player-level-2", "player-level-4"]);
  });

  it("devuelve las posiciones guardadas con el SELECT que envía el cliente Supabase real", async () => {
    const storedPlayer = {
      id: "player-defender",
      organization_id: ORG_ID,
      full_name: "Ana Pérez",
      current_rating: 1000,
      initial_rank: 1,
      skill_level: 3,
      display_order: 1,
      active: true,
      photo_path: null,
      photo_updated_at: null,
      preferred_position: "DEF",
      secondary_position: "MID"
    };
    const requests: URL[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push(url);
      if (url.pathname !== "/rest/v1/players" || (init?.method ?? "GET") !== "GET") {
        throw new Error(`Solicitud inesperada del fixture: ${url.pathname}`);
      }

      // PostgREST returns only selected columns; the generic fake returns the whole row.
      const selected = url.searchParams.get("select");
      if (!selected) throw new Error("El fixture requiere una proyección explícita.");
      const columns = selected === "*" ? Object.keys(storedPlayer) : selected.split(",");
      const projected = Object.fromEntries(columns.map((column) => [
        column, storedPlayer[column as keyof typeof storedPlayer]
      ]));
      return Response.json([projected], { headers: { "content-range": "0-0/1" } });
    });
    const client = createClient<Database>("https://fixture.supabase.co", "test-public-key", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetcher }
    });
    createSupabaseServerClientMock.mockResolvedValue(client);

    const players = await getSelectablePlayers(ORG_ID);

    expect(players).toHaveLength(1);
    expect(players[0]).toMatchObject({
      id: "player-defender", full_name: "Ana Pérez", preferred_position: "DEF", secondary_position: "MID"
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].searchParams.get("organization_id")).toBe(`eq.${ORG_ID}`);
    expect(requests[0].searchParams.get("active")).toBe("eq.true");
  });

  it("devuelve conteos de onboarding y partidos del dashboard admin", async () => {
    const fake = createFakeSupabase({
      players: [
        { id: "player-1", organization_id: ORG_ID, full_name: "Activo", active: true },
        { id: "player-2", organization_id: ORG_ID, full_name: "Inactivo", active: false },
        { id: "player-other", organization_id: "org-2", full_name: "Otro", active: true }
      ],
      matches: [
        { id: "draft-1", organization_id: ORG_ID, status: "draft", scheduled_at: "2026-04-01T20:00:00Z" },
        { id: "confirmed-1", organization_id: ORG_ID, status: "confirmed", scheduled_at: "2026-04-02T20:00:00Z" },
        { id: "finished-1", organization_id: ORG_ID, status: "finished", scheduled_at: "2026-04-03T20:00:00Z" },
        { id: "other-1", organization_id: "org-2", status: "finished", scheduled_at: "2026-04-04T20:00:00Z" }
      ]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);

    const dashboard = await getAdminDashboardData(ORG_ID);

    expect(dashboard).toMatchObject({
      draftsCount: 1,
      confirmedCount: 1,
      finishedCount: 1,
      playersCount: 1
    });
    expect(dashboard.latestMatches.map((match) => match.id)).toEqual([
      "finished-1",
      "confirmed-1",
      "draft-1"
    ]);
  });

  it("encuentra pendientes, próximo confirmado y borrador aunque haya más de ocho fechas futuras", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-04-12T01:00:00Z")); // 11 de abril, 22:00 en Buenos Aires
      const fake = createFakeSupabase({
        matches: [
          { id: "other", organization_id: "org-2", status: "confirmed", scheduled_at: "2025-11-01T20:00:00.000Z" },
          { id: "closed", organization_id: ORG_ID, status: "finished", scheduled_at: "2026-03-01T18:00:00.000Z" },
          { id: "draft", organization_id: ORG_ID, status: "draft", scheduled_at: "2026-04-05T18:00:00.000Z" },
          { id: "overdue", organization_id: ORG_ID, status: "confirmed", scheduled_at: "2026-04-09T19:00:00.000Z" },
          { id: "now", organization_id: ORG_ID, status: "confirmed", scheduled_at: "2026-04-11T22:00:00.000Z" },
          { id: "cancelled", organization_id: ORG_ID, status: "cancelled", scheduled_at: "2026-04-11T22:05:00.000Z" },
          { id: "next-b", organization_id: ORG_ID, status: "confirmed", scheduled_at: "2026-04-11T22:30:00.000Z" },
          { id: "next-a", organization_id: ORG_ID, status: "confirmed", scheduled_at: "2026-04-11T22:30:00.000Z" },
          ...Array.from({ length: 9 }, (_, index) => ({
            id: `later-${index}`, organization_id: ORG_ID, status: "confirmed",
            scheduled_at: `2026-04-${12 + index}T18:00:00.000Z`
          }))
        ]
      });
      createSupabaseServerClientMock.mockResolvedValue(fake.client);

      expect(await getAdminDashboardData(ORG_ID)).toMatchObject({
        draftMatch: { id: "draft" }, pendingResult: { id: "overdue" }, nextMatch: { id: "next-a" },
        draftsCount: 1, confirmedCount: 13, finishedCount: 1, pendingResultsCount: 2
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("incluye nivel de jugadores e invitados en las opciones de equipo", async () => {
    const fake = createFakeSupabase({
      matches: [
        {
          id: "match-1",
          organization_id: ORG_ID,
          status: "draft",
          scheduled_at: "2026-04-01T20:00:00Z"
        }
      ],
      players: [
        {
          id: "player-strong",
          organization_id: ORG_ID,
          full_name: "Jugador Fuerte",
          skill_level: 2,
          current_rating: 1050
        },
        {
          id: "player-low",
          organization_id: ORG_ID,
          full_name: "Jugador Bajo",
          skill_level: 7,
          current_rating: 950
        }
      ],
      match_guests: [
        {
          id: "guest-elite",
          match_id: "match-1",
          guest_name: "Invitado Elite",
          guest_rating: 0.5
        }
      ],
      team_options: [
        {
          id: "option-1",
          match_id: "match-1",
          option_number: 1,
          rating_sum_a: 200,
          rating_sum_b: 180,
          rating_diff: 20
        }
      ],
      team_option_players: [
        {
          team_option_id: "option-1",
          player_id: "player-strong",
          team: "A"
        },
        {
          team_option_id: "option-1",
          player_id: "player-low",
          team: "A"
        }
      ],
      team_option_guests: [
        {
          team_option_id: "option-1",
          guest_id: "guest-elite",
          team: "A"
        }
      ]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);

    const details = await getAdminMatchDetails("match-1", ORG_ID);
    const teamA = details?.options[0]?.teamA ?? [];

    expect(teamA.find((player: { id: string }) => player.id === "player-strong")).toMatchObject({
      skill_level: 2
    });
    expect(teamA.find((player: { id: string }) => player.id === "guest-elite")).toMatchObject({
      skill_level: 0.5
    });
  });

  it("limita la página sin perder estados globales ni enlazar resultados de otro grupo", async () => {
    const saved = "ab100000-0000-4000-8000-000000000001";
    const foreign = "ab100000-0000-4000-8000-000000000002";
    const future = { organization_id: ORG_ID, status: "confirmed", scheduled_at: "2080-01-01T20:00:00Z" };
    const past = { organization_id: ORG_ID, status: "finished", scheduled_at: "2021-01-01T20:00:00Z" };
    createSupabaseServerClientMock.mockResolvedValue(createFakeSupabase({ matches: [
      ...Array.from({ length: 20 }, (_, i) => ({ ...future, id: String(i) })),
      { ...past, id: saved }, { ...past, id: foreign, organization_id: "otro" }
    ] }).client);
    const result = await getAdminMatchesPage(ORG_ID, 2, saved);
    expect(result.matches.map((row) => row.id)).toEqual([saved]);
    expect(result).toMatchObject({ page: 2, pages: 2, confirmedCount: 20, finishedCount: 1, cancelledCount: 0, repeatMatch: { id: saved }, savedId: saved });
    const reset = await getAdminMatchesPage(ORG_ID, 3, foreign);
    expect(reset.page).toBe(1);
    expect(reset.matches).toHaveLength(20);
    expect(reset.savedId).toBeNull();
    createSupabaseServerClientMock.mockResolvedValue(createFakeSupabase({ matches: [{ ...future, id: saved }] }).client);
    expect(await getAdminMatchesPage(ORG_ID, 1, saved)).toMatchObject({ repeatMatch: null, savedId: null });
  });

  it("pagina partidos aun cuando el servidor limita cada página a menos de 500 filas", async () => {
    const ids = Array.from({ length: 1105 }, (_, index) => `match-${String(index).padStart(4, "0")}`);
    const fake = createFakeSupabase({ matches: ids.map((id) => ({ id, organization_id: ORG_ID, status: "finished", scheduled_at: "2026-09-25T21:00:00Z" })) });
    const originalFrom = fake.client.from.bind(fake.client);
    const ranges: number[] = [];
    vi.spyOn(fake.client, "from").mockImplementation((table) => {
      const query = originalFrom(table);
      const originalRange = query.range.bind(query);
      vi.spyOn(query, "range").mockImplementation((from, to) => {
        ranges.push(from);
        return originalRange(from, Math.min(to, from + 72));
      });
      return query;
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    const matches = await getAdminMatches(ORG_ID);
    expect(matches.map((match) => match.id)).toEqual([...ids].reverse());
    expect(new Set(matches.map((match) => match.id)).size).toBe(1105);
    expect(ranges.slice(0, 3)).toEqual([0, 73, 146]);
  });

  it("pagina plantel y convocables con desempate estable por id sin incluir otro grupo", async () => {
    const ids = Array.from({ length: 1105 }, (_, index) => `player-${String(index).padStart(4, "0")}`);
    const fake = createFakeSupabase({ players: [
      ...[...ids].reverse().map((id) => ({ id, organization_id: ORG_ID, full_name: "Mismo nombre", skill_level: 3, display_order: 1, active: true })),
      { id: "other", organization_id: "other-group", full_name: "Mismo nombre", active: true },
      { id: "inactive", organization_id: ORG_ID, full_name: "Mismo nombre", skill_level: 3, display_order: 1, active: false }
    ] });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    expect((await getSelectablePlayers(ORG_ID)).map((player) => player.id)).toEqual(ids);
    expect((await getAdminPlayers(ORG_ID)).map((player) => player.id)).toEqual(["inactive", ...ids]);
  });

  it("obtiene todas las membresías de administradores y no sólo las primeras 1000", async () => {
    const fake = createFakeSupabase({ organization_admins: Array.from({ length: 1105 }, (_, index) => ({
      id: `membership-${String(index).padStart(4, "0")}`, organization_id: ORG_ID, admin_id: `admin-${index}`, created_at: "2026-09-01T00:00:00Z"
    })) });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    expect((await getOrganizationAdminData(ORG_ID)).admins).toHaveLength(1105);
  });

  it("pagina participantes del detalle y divide los ids de jugadores en lotes", async () => {
    const ids = Array.from({ length: 1105 }, (_, index) => `player-${String(index).padStart(4, "0")}`);
    const fake = createFakeSupabase({
      matches: [{ id: "match-1", organization_id: ORG_ID, scheduled_at: "2026-09-25T21:00:00Z" }],
      team_options: [{ id: "option-1", match_id: "match-1", option_number: 1 }],
      team_option_players: ids.map((id) => ({ team_option_id: "option-1", player_id: id, team: "A" })),
      players: ids.map((id) => ({ id, organization_id: ORG_ID, full_name: "Jugador", skill_level: 3 }))
    });
    const originalFrom = fake.client.from.bind(fake.client);
    const batches: number[] = [];
    vi.spyOn(fake.client, "from").mockImplementation((table) => {
      const query = originalFrom(table);
      const originalIn = query.in.bind(query);
      vi.spyOn(query, "in").mockImplementation((column, values) => {
        if (table === "players") batches.push(values.length);
        return originalIn(column, values);
      });
      return query;
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    expect((await getAdminMatchDetails("match-1", ORG_ID))?.options[0]?.teamA).toHaveLength(1105);
    expect(batches).toEqual([200, 200, 200, 200, 200, 105]);
  });

  it("propaga un fallo posterior sin devolver una lista parcial como si fuera completa", async () => {
    const fake = createFakeSupabase({ matches: Array.from({ length: 501 }, (_, index) => ({ id: `match-${index}`, organization_id: ORG_ID, scheduled_at: "2026-09-25T21:00:00Z" })) });
    const originalFrom = fake.client.from.bind(fake.client);
    vi.spyOn(fake.client, "from").mockImplementation((table) => {
      const query = originalFrom(table);
      const originalRange = query.range.bind(query);
      vi.spyOn(query, "range").mockImplementation((from, to) => {
        if (from === 500) throw new Error("Falló la segunda página.");
        return originalRange(from, to);
      });
      return query;
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    await expect(getAdminMatches(ORG_ID)).rejects.toThrow("Falló la segunda página.");
  });
});
