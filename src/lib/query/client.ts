import { matchResultResponseSchema, matchResultSchema } from "@/lib/domain/match-result";
import type {
  OrganizationMatchesResponse,
  OrganizationStandingsResponse,
  UpdateMatchResultPayload
} from "@/lib/query/types";

async function parseApiError(response: Response) {
  const fallbackMessage = `Request failed with status ${response.status}`;
  try {
    const json = (await response.json()) as { error?: string };
    if (typeof json.error === "string" && json.error.trim().length) {
      return json.error;
    }
  } catch {
    return fallbackMessage;
  }
  return fallbackMessage;
}

export async function fetchOrganizationStandings(organizationId: string, season = "current", signal?: AbortSignal) {
  const params = new URLSearchParams();
  params.set("season", season);
  const response = await fetch(`/api/organizations/${organizationId}/standings?${params.toString()}`, {
    method: "GET",
    signal,
    headers: {
      "content-type": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const data = (await response.json()) as OrganizationStandingsResponse;
  return data.standings;
}

export async function fetchOrganizationMatches(params: { organizationId: string; page: number; pageSize: number; season?: string }, signal?: AbortSignal) {
  const { organizationId, page, pageSize, season = "current" } = params;
  const searchParams = new URLSearchParams();
  searchParams.set("page", String(page));
  searchParams.set("pageSize", String(pageSize));
  searchParams.set("season", season);
  const response = await fetch(`/api/organizations/${organizationId}/matches?${searchParams.toString()}`, {
    method: "GET",
    signal,
    headers: {
      "content-type": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  return (await response.json()) as OrganizationMatchesResponse;
}

export async function updateMatchResult(params: {
  organizationId: string;
  matchId: string;
  payload: UpdateMatchResultPayload;
}) {
  const payload = matchResultSchema.safeParse(params.payload);
  if (!payload.success) {
    throw new Error("Revisá los datos del resultado y la versión del partido antes de guardar.");
  }
  const response = await fetch(
    `/api/admin/organizations/${params.organizationId}/matches/${params.matchId}/result`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(payload.data)
    }
  );

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const saved = matchResultResponseSchema.safeParse(await response.json().catch(() => null));
  if (!saved.success || saved.data.organizationId !== params.organizationId || saved.data.matchId !== params.matchId
    || saved.data.resultVersion !== payload.data.expectedVersion + 1) {
    throw new Error("No pudimos confirmar el guardado. Recargá el partido antes de volver a intentarlo.");
  }
  return saved.data;
}
