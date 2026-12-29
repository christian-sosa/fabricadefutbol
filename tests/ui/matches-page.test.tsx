import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getHistory, getCalendar, getSeasons, resolveOrganization, getAdminOrganizations } = vi.hoisted(() => ({
  getHistory: vi.fn(), getCalendar: vi.fn(), getSeasons: vi.fn(), resolveOrganization: vi.fn(), getAdminOrganizations: vi.fn()
}));
vi.mock("@/lib/queries/public", () => ({
  getMatchHistoryCardsPage: getHistory,
  getMatchCalendarActivity: getCalendar,
  getOrganizationSeasons: getSeasons,
  resolvePublicOrganization: resolveOrganization,
  getViewerAdminOrganizations: getAdminOrganizations
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(window.location.search) }));
import MatchesPage from "@/app/matches/page";

async function renderMatches(params: Record<string, string>) {
  window.history.replaceState(null, "", "/matches?" + new URLSearchParams(params));
  const page = await MatchesPage({ searchParams: Promise.resolve(params) });
  render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  getHistory.mockImplementation(async (organizationId, { page }) => ({
    organizationId, matches: [], pagination: { page, totalCount: 23, totalPages: 3 }
  }));
  getCalendar.mockResolvedValue({ matches: [], season: null });
  getSeasons.mockResolvedValue([{ id: "active", label: "Temporada 2026", startsAt: "2026-01-01", status: "active" }]);
  getAdminOrganizations.mockResolvedValue([]);
  resolveOrganization.mockResolvedValue({ organizations: [], selectedOrganization: { id: "group-1", slug: "grupo", name: "Grupo" } });
});

describe("server history page", () => {
  it("fetches and hydrates the selected URL page on reload", async () => {
    await renderMatches({ org: "grupo", season: "all", page: "2" });
    expect(getHistory).toHaveBeenCalledWith("group-1", { page: 2, pageSize: 10, season: "all" });
    expect(screen.getByText("Página 2 de 3 · 23 partidos")).toBeInTheDocument();
    expect(getCalendar).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Ver calendario" })).toHaveAttribute("href", "/matches?org=grupo&season=all&page=2&view=calendar");
  });

  it.each(["calendar", "list"])("permite recuperar una temporada ajena al grupo sin mostrar datos de otro período (%s)", async (view) => {
    await renderMatches({ org: "grupo", season: "abcdef01-1111-4444-8888-555555555555", page: "4", view });
    expect(screen.getByRole("heading", { name: "Temporada no disponible" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver temporada actual" })).toHaveAttribute("href",
      view === "calendar" ? "/matches?org=grupo&view=calendar" : "/matches?org=grupo");
    expect(screen.queryByText(/Página 4|El calendario espera/)).not.toBeInTheDocument();
  });

  it("defaults malformed page and season parameters without passing them to the database", async () => {
    await renderMatches({ org: "grupo", season: "unknown", page: "2e8" });
    expect(getHistory).toHaveBeenCalledWith("group-1", { page: 1, pageSize: 10, season: "current" });
    expect(screen.getByText("Página 1 de 3 · 23 partidos")).toBeInTheDocument();
  });

  it("reads calendar activity only when requested and keeps the list return context", async () => {
    await renderMatches({ org: "grupo", season: "all", page: "3", view: "calendar" });

    expect(getCalendar).toHaveBeenCalledWith("group-1", "all");
    expect(getHistory).not.toHaveBeenCalled();
    expect(screen.getByText("El calendario espera el primer partido")).toBeInTheDocument();
    expect(screen.queryByText(/Página 3 de/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver a la lista" })).toHaveAttribute("href", "/matches?org=grupo&season=all&page=3");
  });

  it("keeps calendar mode when changing seasons and resets pagination for that season", async () => {
    const closedSeason = "00000000-0000-4000-8000-000000000001";
    getSeasons.mockResolvedValue([
      { id: "active", label: "Temporada 2026", status: "active" },
      { id: closedSeason, label: "Temporada 2025", status: "closed" }
    ]);
    await renderMatches({ org: "grupo", season: closedSeason, page: "3", view: "calendar" });

    expect(getCalendar).toHaveBeenCalledWith("group-1", closedSeason);
    expect(screen.getByRole("link", { name: "Temporada 2026" })).toHaveAttribute("href", "/matches?org=grupo&view=calendar");
    expect(screen.getByRole("link", { name: "Temporada 2025" })).toHaveAttribute("href", `/matches?org=grupo&season=${closedSeason}&view=calendar`);
    expect(screen.getByRole("link", { name: "Histórico" })).toHaveAttribute("href", "/matches?org=grupo&season=all&view=calendar");
    expect(screen.getByRole("link", { name: "Volver a la lista" })).toHaveAttribute("href", `/matches?org=grupo&season=${closedSeason}&page=3`);
  });

  it("falls back to the list for unknown views without fetching the calendar", async () => {
    await renderMatches({ org: "grupo", view: "other" });
    expect(getCalendar).not.toHaveBeenCalled();
    expect(getHistory).toHaveBeenCalledWith("group-1", { page: 1, pageSize: 10, season: "current" });
    expect(screen.getByRole("link", { name: "Ver calendario" })).toHaveAttribute("href", "/matches?org=grupo&view=calendar");
  });

  it("does not query or offer the calendar without a selected group", async () => {
    resolveOrganization.mockResolvedValue({ organizations: [], selectedOrganization: null });
    await renderMatches({ view: "calendar" });
    expect(getCalendar).not.toHaveBeenCalled();
    expect(getHistory).not.toHaveBeenCalled();
    expect(getSeasons).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /Ver calendario|Volver a la lista/ })).not.toBeInTheDocument();
  });

  it("ofrece elegir un grupo ante un enlace inválido sin mostrar datos ajenos", async () => {
    resolveOrganization.mockResolvedValue({ organizations: [{ id: "g", slug: "visible", name: "La banda" }], selectedOrganization: null });
    await renderMatches({ org: "inexistente", view: "calendar" });
    expect(screen.getByText(/No encontramos este grupo/)).toBeVisible();
    expect(screen.getByRole("link", { name: "La banda" })).toHaveAttribute("href", "/matches?view=calendar&org=visible");
    expect(getHistory).not.toHaveBeenCalled();
    expect(getCalendar).not.toHaveBeenCalled();
  });
});
