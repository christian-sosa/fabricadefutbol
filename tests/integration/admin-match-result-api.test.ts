import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), client: vi.fn(), rpc: vi.fn(), refresh: vi.fn(), analytics: vi.fn()
}));
vi.mock("@/lib/auth/admin", () => ({ assertOrganizationAdminAction: mocks.authorize }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.client }));
vi.mock("@/lib/queries/public", () => ({ refreshOrganizationPublicSnapshotSafe: mocks.refresh }));
vi.mock("@/lib/analytics/server", () => ({ recordAnalyticsEvent: mocks.analytics }));
vi.mock("@/lib/observability/log", () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

import { PATCH } from "@/app/api/admin/organizations/[organizationId]/matches/[matchId]/result/route";

import { updateMatchResult } from "@/lib/query/client";
import type { UpdateMatchResultPayload } from "@/lib/query/types";

const context = { params: Promise.resolve({ organizationId: "group-a", matchId: "match-1" }) };
const basePayload = { expectedVersion: 7, scoreA: 3, scoreB: 0 };
function request(body: unknown) {
  return new Request("http://localhost/api/admin/organizations/group-a/matches/match-1/result", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
}

describe("API de resultado con autores privados", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorize.mockResolvedValue({ userId: "admin-1" });
    mocks.client.mockResolvedValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: { first_finished: false, result_version: 8, season_id: "season-1" }, error: null });
    mocks.refresh.mockResolvedValue(undefined);
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it("envía goles, formación y versión juntos a la operación atómica sin confiar en nombres del cliente", async () => {
    const payload: UpdateMatchResultPayload = {
      ...basePayload,
      scorers: [{ participantId: "newGuest:1", goals: 2 }],
      lineup: {
        assignments: [{ participantId: "player:p1", team: "A" }],
        newGuests: [{ clientId: "1", name: "Refuerzo", rating: 3, team: "A" }]
      }
    };
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      expect(path).toBe("/api/admin/organizations/group-a/matches/match-1/result");
      expect(init.method).toBe("PATCH");
      const response = await PATCH(new Request(new URL(path, "http://localhost"), init), context);
      expect(response.status).toBe(200);
      return response;
    });
    const saved = await updateMatchResult({ organizationId: "group-a", matchId: "match-1", payload });
    expect(mocks.authorize).toHaveBeenCalledWith("group-a");
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("save_group_match_result", {
      p_organization_id: "group-a", p_match_id: "match-1", p_expected_version: 7, p_input: payload, p_finish: true
    });
    expect(saved).toEqual({ success: true, organizationId: "group-a", matchId: "match-1", resultVersion: 8, firstFinished: false });
    expect(mocks.analytics).not.toHaveBeenCalled();
  });

  it.each([
    [[{ participantId: "player:p1", goals: 1 }, { participantId: "player:p1", goals: 2 }]],
    [[{ participantId: "player:p1", goals: 0 }]],
    [[{ participantId: "player:p1", goals: 1.5 }]],
    [[{ participantId: "player:p1", goals: 1000 }]],
    [[{ participantId: "player:p1", goals: 1, display_name: "Nombre falso" }]]
  ])("rechaza autores inválidos antes de ejecutar escrituras: %j", async (scorers) => {
    const response = await PATCH(request({ ...basePayload, scorers }), context);
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("distingue borrar todos los autores de omitirlos al corregir otro dato", async () => {
    await PATCH(request({ ...basePayload, scorers: [] }), context);
    expect(mocks.rpc.mock.calls[0][1].p_input.scorers).toEqual([]);
    await PATCH(request(basePayload), context);
    expect(mocks.rpc.mock.calls[1][1].p_input).not.toHaveProperty("scorers");
  });

  it.each([undefined, null, "0", -1, 1.5])("rechaza una versión ausente o inválida (%j) sin escribir", async (expectedVersion) => {
    const response = await PATCH(request({ ...basePayload, expectedVersion }), context);
    expect(response.status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("informa un cuerpo JSON truncado como solicitud inválida", async () => {
    const response = await PATCH(new Request("http://localhost/result", { method: "PATCH", body: '{"expectedVersion":' }), context);
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("impide escrituras de un administrador sin acceso al grupo", async () => {
    mocks.authorize.mockRejectedValueOnce(new Error("No autorizado para administrar este grupo."));
    const response = await PATCH(request({ ...basePayload, scorers: [{ participantId: "player:p1", goals: 2 }] }), context);
    expect(response.status).toBe(403);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("conserva el conflicto de versión cuando otro admin ya corrigió los goleadores", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "El partido cambio mientras lo editabas." } });
    const response = await PATCH(request({ ...basePayload, scorers: [] }), context);
    expect(response.status).toBe(409);
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.analytics).not.toHaveBeenCalled();
  });
});
