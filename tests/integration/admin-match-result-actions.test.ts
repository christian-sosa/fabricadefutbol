import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createSupabaseServerClientMock,
  redirectMock,
  revalidatePathMock,
  confirmTeamOptionMock,
  refreshOrganizationPublicSnapshotSafeMock,
  saveMatchResultMock
} = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    const error = new Error(`NEXT_REDIRECT: ${url}`) as Error & { digest: string; url: string };
    error.digest = `NEXT_REDIRECT;replace;${url};false`;
    error.url = url;
    throw error;
  }),
  revalidatePathMock: vi.fn(),
  confirmTeamOptionMock: vi.fn(),
  refreshOrganizationPublicSnapshotSafeMock: vi.fn(),
  saveMatchResultMock: vi.fn()
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock
}));

vi.mock("@/lib/next-redirect", () => ({
  isNextRedirectError: (error: unknown) =>
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")
}));

vi.mock("@/lib/auth/admin", () => ({
  assertOrganizationAdminAction: vi.fn(async () => ({
    userId: "admin-1",
    email: "admin@example.com",
    displayName: "Admin",
    isSuperAdmin: false
  })),
  getOrganizationQueryKeyById: vi.fn(async () => "la-banda")
}));

vi.mock("@/lib/queries/public", () => ({
  refreshOrganizationPublicSnapshotSafe: refreshOrganizationPublicSnapshotSafeMock
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock
}));

vi.mock("@/lib/domain/match-workflow", () => ({
  confirmTeamOption: confirmTeamOptionMock,
  regenerateDraftTeamOptions: vi.fn(),
  saveConfirmedMatchLineup: vi.fn(),
  saveMatchResult: saveMatchResultMock
}));

import { confirmOptionAction, deleteMatchAction, saveResultAction, updateMatchAction } from "@/app/admin/(panel)/matches/[id]/actions";
import { createFakeSupabase } from "../helpers/fake-supabase";

describe("admin match result actions", () => {
  beforeEach(() => {
    createSupabaseServerClientMock.mockResolvedValue({ from: vi.fn() });
    redirectMock.mockClear();
    revalidatePathMock.mockClear();
    refreshOrganizationPublicSnapshotSafeMock.mockClear();
    confirmTeamOptionMock.mockClear();
    confirmTeamOptionMock.mockResolvedValue(undefined);
    saveMatchResultMock.mockClear();
    saveMatchResultMock.mockResolvedValue({ firstFinished: true, resultVersion: 1, seasonId: "season-1" });
  });

  it("redirige al partido publico despues de confirmar una opcion", async () => {
    const formData = new FormData();
    formData.set("optionId", "00000000-0000-4000-8000-000000000101");
    formData.set("teamALabel", "Los Pibes");
    formData.set("teamBLabel", "Veteranos");

    await expect(confirmOptionAction("match-1", "org-1", formData)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });

    const redirectedTo = redirectMock.mock.calls.at(-1)?.[0];
    expect(typeof redirectedTo).toBe("string");
    const redirectUrl = new URL(String(redirectedTo), "http://localhost");

    expect(redirectUrl.pathname).toBe("/matches/match-1");
    expect(redirectUrl.searchParams.get("org")).toBe("la-banda");
    expect(String(redirectedTo)).not.toContain("/admin/matches/match-1");
    expect(confirmTeamOptionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        matchId: "match-1",
        organizationId: "org-1",
        teamALabel: "Los Pibes",
        teamBLabel: "Veteranos"
      })
    );
  });

  it.each([null, " "])("no confunde una versión ausente o vacía con la primera versión explícita", async (version) => {
    const formData = new FormData();
    if (version !== null) formData.set("expectedVersion", version);
    formData.set("scoreA", "3");
    formData.set("scoreB", "2");
    formData.set("notes", "");
    formData.set("mvpParticipantId", "");
    formData.set("lineupPayload", "");
    await expect(saveResultAction("match-1", "org-1", formData)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });
    expect(saveMatchResultMock).not.toHaveBeenCalled();
    expect(refreshOrganizationPublicSnapshotSafeMock).not.toHaveBeenCalled();
  });

  function resultForm(scoreA: string, scoreB: string) {
    const formData = new FormData();
    formData.set("expectedVersion", "0");
    formData.set("scoreA", scoreA);
    formData.set("scoreB", scoreB);
    formData.set("notes", "");
    formData.set("mvpParticipantId", "");
    formData.set("lineupPayload", "");
    return formData;
  }

  it.each([
    ["scoreA", ""], ["scoreB", "   "], ["scoreA", null]
  ] as const)("evita convertir en cero un dato incompleto (%s, %s)", async (key, value) => {
    const formData = resultForm("3", "2");
    if (value === null) formData.delete(key);
    else formData.set(key, value);
    await expect(saveResultAction("match-1", "org-1", formData)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });
    expect(saveMatchResultMock).not.toHaveBeenCalled();
    const redirectUrl = new URL(String(redirectMock.mock.calls.at(-1)?.[0]), "http://localhost");
    expect(redirectUrl.searchParams.get("error")).toMatch(/goles/);
  });

  it.each([[3, 2], [0, 0]])("vuelve al listado editable de partidos después de cargar %i a %i", async (scoreA, scoreB) => {
    const formData = resultForm(String(scoreA), String(scoreB));

    await expect(saveResultAction("match-1", "org-1", formData)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });

    const redirectedTo = redirectMock.mock.calls.at(-1)?.[0];
    expect(typeof redirectedTo).toBe("string");
    const redirectUrl = new URL(String(redirectedTo), "http://localhost");

    expect(redirectUrl.pathname).toBe("/admin/matches");
    expect(redirectUrl.searchParams.get("org")).toBe("la-banda");
    expect(redirectUrl.searchParams.get("view")).toBe("edit");
    expect(redirectUrl.searchParams.get("success")).toBe("Resultado guardado.");
    expect(redirectUrl.searchParams.get("savedMatch")).toBe("match-1");
    expect(String(redirectedTo)).not.toContain("/admin/matches/match-1");
    expect(saveMatchResultMock).toHaveBeenCalledWith(
      expect.objectContaining({
        matchId: "match-1",
        organizationId: "org-1",
        resultInput: expect.objectContaining({ expectedVersion: 0, scoreA, scoreB })
      })
    );
    expect(refreshOrganizationPublicSnapshotSafeMock).toHaveBeenCalledWith("org-1");
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/matches");
  });

  function matchDateFixture(status = "finished", seasonId: string | null = "season-1") {
    const fake = createFakeSupabase({
      matches: [{ id: "match-1", organization_id: "org-1", status, season_id: seasonId,
        scheduled_at: "2026-09-13T22:00:00.000Z", location: "Cancha vieja", result_version: 1 }],
      organization_seasons: [{ id: "season-1", organization_id: "org-1", starts_at: "2026-07-01", ends_at: "2027-06-30" }]
    });
    createSupabaseServerClientMock.mockResolvedValue(fake.client);
    return fake;
  }

  async function changeMatchDate(date: string, venueId = "keep") {
    const formData = new FormData();
    formData.set("scheduledDate", date);
    formData.set("scheduledTime", "01:30");
    formData.set("venueId", venueId);
    await expect(updateMatchAction("match-1", "org-1", formData)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });
    return new URL(String(redirectMock.mock.calls.at(-1)?.[0]), "http://localhost");
  }

  it.each(["draft", "confirmed"] as const)("permite borrar un %s que sigue en la versión revisada", async (status) => {
    const fake = matchDateFixture(status, null);
    await expect(deleteMatchAction("match-1", "org-1", status, 1)).rejects.toMatchObject({ url: "/admin?org=la-banda" });
    expect(fake.table("matches")).toEqual([]);
    expect(refreshOrganizationPublicSnapshotSafeMock).toHaveBeenCalledWith("org-1");
  });

  it.each([
    ["draft", 1], ["confirmed", 0], [undefined, undefined]
  ] as const)("no borra un confirmado desde una pantalla obsoleta o incompleta (%s, %s)", async (status, version) => {
    const fake = matchDateFixture("confirmed", null);
    await expect(deleteMatchAction("match-1", "org-1", status, version)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });
    expect(fake.table("matches")).toHaveLength(1);
    expect(new URL(redirectMock.mock.calls.at(-1)![0], "http://localhost").searchParams.get("error")).toMatch(/recargá/i);
    expect(refreshOrganizationPublicSnapshotSafeMock).not.toHaveBeenCalled();
  });

  it("conserva el partido si otro admin cambia la convocatoria durante la comprobación del resultado", async () => {
    const fake = matchDateFixture("confirmed", null);
    createSupabaseServerClientMock.mockResolvedValue({
      ...fake.client,
      from(table: Parameters<typeof fake.client.from>[0]) {
        if (table === "match_result") {
          void fake.client.from("matches").update({ result_version: 2 }).eq("id", "match-1").select("id").maybeSingle();
        }
        return fake.client.from(table);
      }
    });
    await expect(deleteMatchAction("match-1", "org-1", "confirmed", 1)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT")
    });
    expect(fake.table("matches")[0]).toMatchObject({ status: "confirmed", result_version: 2 });
    expect(refreshOrganizationPublicSnapshotSafeMock).not.toHaveBeenCalled();
  });

  it.each(["2026-06-30", "2027-07-01"])("no mueve un finalizado fuera de su temporada: %s", async (date) => {
    const fake = matchDateFixture();
    const url = await changeMatchDate(date);
    expect(url.searchParams.get("error")).toBe("La fecha de un partido finalizado debe quedar en la misma temporada.");
    expect(fake.table("matches")[0]).toMatchObject({scheduled_at: "2026-09-13T22:00:00.000Z", location: "Cancha vieja"});
    expect(refreshOrganizationPublicSnapshotSafeMock).not.toHaveBeenCalled();
  });

  it.each(["2026-07-01", "2027-01-01", "2027-06-30"])("permite cambiar fecha y hora dentro del intervalo inclusivo: %s", async (date) => {
    const fake = matchDateFixture();
    const url = await changeMatchDate(date);
    expect(url.searchParams.has("error")).toBe(false);
    expect(fake.table("matches")[0]).toMatchObject({scheduled_at: `${date}T01:30:00.000Z`, location: "Cancha vieja", season_id: "season-1"});
  });

  it.each(["00000000-0000-4000-8000-000000000010", ""])("envía la selección %j sin reutilizar la etiqueta anterior", async (venueId) => {
    const fake = matchDateFixture();
    const url = await changeMatchDate("", venueId);
    expect(url.searchParams.has("error")).toBe(false);
    expect(fake.table("matches")[0]).toMatchObject({ venue_id: venueId || null, location: null });
  });

  it("conserva la fecha al cambiar solo la hora y protege el año de partidos antiguos sin temporada", async () => {
    const fake = matchDateFixture("finished", null);
    expect((await changeMatchDate("")).searchParams.has("error")).toBe(false);
    expect(fake.table("matches")[0]).toMatchObject({scheduled_at: "2026-09-13T01:30:00.000Z"});
    expect((await changeMatchDate("2027-01-01")).searchParams.get("error")).toBe("La fecha de un partido finalizado debe quedar en la misma temporada.");
  });

  it("no mueve la fecha si otra pestaña termina el partido entre la lectura y la actualización", async () => {
    const fake = matchDateFixture("confirmed", null);
    let matchReads = 0;
    createSupabaseServerClientMock.mockResolvedValue({
      ...fake.client,
      from(table: Parameters<typeof fake.client.from>[0]) {
        if (table === "matches" && ++matchReads === 2) {
          void fake.client.from("matches").update({status: "finished", result_version: 2}).eq("id", "match-1").select("id").maybeSingle();
        }
        return fake.client.from(table);
      }
    });
    const url = await changeMatchDate("2027-01-01");
    expect(url.searchParams.get("error")).toContain("El partido cambio mientras lo editabas");
    expect(fake.table("matches")[0]).toMatchObject({status: "finished", scheduled_at: "2026-09-13T22:00:00.000Z"});
    expect(refreshOrganizationPublicSnapshotSafeMock).not.toHaveBeenCalled();
  });
});
