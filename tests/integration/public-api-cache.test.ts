import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase } from "../helpers/fake-supabase";
const { publicClient } = vi.hoisted(() => ({ publicClient: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createSupabasePublicClient: publicClient }));
import { GET as getStandings } from "@/app/api/organizations/[organizationId]/standings/route";
import { GET as getMatches } from "@/app/api/organizations/[organizationId]/matches/route";

beforeEach(() => {
  vi.clearAllMocks();
  publicClient.mockReturnValue(createFakeSupabase({
    matches: [
      { id: "played", organization_id: "group", status: "finished" },
      { id: "cancelled", organization_id: "group", status: "cancelled" },
      { id: "other", organization_id: "another", status: "finished" }
    ]
  }).client);
});

describe("public group API cache isolation", () => {
  it("returns no standings for a season belonging to a different group", async () => {
    const season = "aaaaaaaa-0000-4000-8000-000000002026";
    publicClient.mockReturnValue(createFakeSupabase({
      players: [{ id: "player", organization_id: "group", active: true, full_name: "Sofi", current_rating: 1030 }],
      organization_seasons: [{ id: season, organization_id: "another", label: "2026", starts_at: "2026-01-01", ends_at: "2026-12-31" }]
    }).client);
    const response = await getStandings(new Request(`https://example.test/api/organizations/group/standings?season=${season}`),
      { params: Promise.resolve({ organizationId: "group" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ organizationId: "group", standings: [], matchCount: 0 });
  });

  it.each([
    ["standings", getStandings],
    ["matches", getMatches]
  ] as const)("keeps %s responses out of shared caches for anonymous and authenticated requests", async (path, handler) => {
    for (const cookie of ["", "sb-session=privileged-session"]) {
      const response = await handler(new Request(`https://example.test/api/organizations/group/${path}?season=all`, {
        headers: cookie ? { cookie } : {}
      }), { params: Promise.resolve({ organizationId: "group" }) });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("server-timing")).toMatch(/^group-query;dur=\d+(\.\d+)?$/);
      const body = await response.json();
      if (path === "standings") expect(body).toMatchObject({ organizationId: "group", standings: [], matchCount: 1 });
      else expect(body.pagination.totalCount).toBe(2);
    }
  });
});
