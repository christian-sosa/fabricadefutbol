import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchOrganizationMatches, fetchOrganizationStandings, updateMatchResult } from "@/lib/query/client";
import type { UpdateMatchResultPayload } from "@/lib/query/types";

const fetcher = vi.fn<typeof fetch>();
beforeEach(() => {fetcher.mockReset(); vi.stubGlobal("fetch", fetcher);});
afterEach(() => { vi.unstubAllGlobals(); });
describe("public and result HTTP client behavior", () => {
  it("keeps organization, season and pagination scopes in requests", async () => {
    const ranking = { organizationId: "group-1", standings: [{ playerId: "player-1" }], matchCount: 12 };
    fetcher.mockResolvedValueOnce(Response.json(ranking));
    expect(await fetchOrganizationStandings("group-1", "season + historic")).toEqual(ranking);
    expect(fetcher.mock.calls[0][0]).toBe("/api/organizations/group-1/standings?season=season+%2B+historic");
    const response = {matches: [], pagination: {page: 2}};
    fetcher.mockResolvedValueOnce(Response.json(response));
    expect(await fetchOrganizationMatches({organizationId: "group-1", page: 2, pageSize: 20, season: "all"})).toEqual(response);
    expect(String(fetcher.mock.calls[1][0])).toContain("page=2&pageSize=20&season=all");
  });
  it("sends one versioned acta, preserves failure and permits an explicit retry", async () => {
    const request = {organizationId: "group-1", matchId: "match-1", payload: {
      expectedVersion: 7, scoreA: 3, scoreB: 2, mvpParticipantId: null, notes: "Keep these notes",
      scorers: [{participantId: "player:1", goals: 2}],
      lineup: {assignments: [{participantId: "player:1", team: "A" as const}], handicapTeam: "A" as const, absencePenaltyParticipantIds: ["player:2"]}
    }};
    fetcher.mockResolvedValueOnce(Response.json({error: "Reintentá más tarde"}, {status: 503}));
    await expect(updateMatchResult(request)).rejects.toThrow("Reintentá más tarde");
    expect(fetcher).toHaveBeenCalledOnce();
    const saved = { success: true, organizationId: "group-1", matchId: "match-1", firstFinished: false, resultVersion: 8 };
    fetcher.mockResolvedValueOnce(Response.json(saved));
    await expect(updateMatchResult(request)).resolves.toEqual(saved);
    expect(fetcher.mock.calls[1]).toEqual(fetcher.mock.calls[0]);
    expect(fetcher.mock.calls[1][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual(request.payload);
  });
  it.each([
    { scoreA: 1, scoreB: 0 },
    { scoreA: 1, scoreB: 0, expectedVersion: -1 },
    { scoreA: 1, scoreB: 0, expectedVersion: 0, scorers: [{ participantId: "player:1", goals: 0 }] }
  ])("rechaza un acta inválida antes de enviarla al servidor", async (payload) => {
    // Simula una llamada sin las garantías de TypeScript.
    await expect(updateMatchResult({ organizationId: "group-1", matchId: "match-1", payload: payload as UpdateMatchResultPayload }))
      .rejects.toThrow(/revisá|versión/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    { resultVersion: undefined },
    { resultVersion: 0 },
    { resultVersion: 2 },
    { firstFinished: undefined },
    { success: false },
    { organizationId: "group-2" },
    { matchId: "match-2" }
  ])("no confirma un HTTP 200 incompleto o de otro partido", async (changes) => {
    fetcher.mockResolvedValueOnce(Response.json({
      success: true, organizationId: "group-1", matchId: "match-1", firstFinished: true, resultVersion: 1, ...changes
    }));
    await expect(updateMatchResult({ organizationId: "group-1", matchId: "match-1", payload: { expectedVersion: 0, scoreA: 1, scoreB: 0 } }))
      .rejects.toThrow(/confirmar/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it.each([
    new Response("bad gateway", {status: 503}), Response.json({}, {status: 503}), Response.json({error: "  "}, {status: 503})
  ])("does not turn an unreadable API failure into empty data", async (response) => {
    fetcher.mockResolvedValue(response);
    await expect(fetchOrganizationStandings("group-1")).rejects.toThrow("503");
  });
  it("pide verificar el partido sin reenviar el acta si el servidor devuelve HTML con estado 200", async () => {
    fetcher.mockResolvedValueOnce(new Response("<html>Sesión vencida</html>", { headers: { "Content-Type": "text/html" } }));
    await expect(updateMatchResult({ organizationId: "group-1", matchId: "match-1", payload: { expectedVersion: 0, scoreA: 1, scoreB: 0 } }))
      .rejects.toThrow(/recargá el partido/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("propagates stale version conflicts and transport failures", async () => {
    fetcher.mockResolvedValueOnce(Response.json({error: "Otra pestaña guardó una versión nueva"}, {status: 409}));
    await expect(updateMatchResult({organizationId: "group-1", matchId: "match-1", payload: {expectedVersion: 2, scoreA: 1, scoreB: 0}})).rejects.toThrow("Otra pestaña");
    fetcher.mockRejectedValueOnce(new TypeError("Network unavailable"));
    await expect(fetchOrganizationMatches({organizationId: "group-1", page: 1, pageSize: 20})).rejects.toThrow("Network unavailable");
  });
});
