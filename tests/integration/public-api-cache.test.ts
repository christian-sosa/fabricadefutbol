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
