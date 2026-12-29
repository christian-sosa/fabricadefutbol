import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { client } = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createSupabasePublicClient: client }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@vercel/analytics", () => ({ track: vi.fn() }));

import GroupsPage from "@/app/groups/page";
import PlayerDetailPage from "@/app/players/[id]/page";
import RankingPage from "@/app/ranking/page";
import { createFakeSupabase } from "../helpers/fake-supabase";

const org = "cancha";
const groupId = "bbbbbbbb-0000-4000-8000-000000002026";
const playerId = "aaaaaaaa-0000-4000-8000-000000002026";
const yearId = "cccccccc-0000-4000-8000-000000002026";
const missingId = "eeeeeeee-0000-4000-8000-000000002025";

async function renderRanking(params: Record<string, string>) {
  const page = await RankingPage({ searchParams: Promise.resolve(params) });
  const queryClient = new QueryClient();
  const view = render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
  return async (nextParams: Record<string, string>) => {
    const nextPage = await RankingPage({ searchParams: Promise.resolve(nextParams) });
    view.rerender(<QueryClientProvider client={queryClient}>{nextPage}</QueryClientProvider>);
  };
}

describe("ficha de grupo y ranking público", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    client.mockReturnValue(createFakeSupabase({
      organizations: [{ id: groupId, slug: org, name: "La cancha", archived_at: null, is_listed: true, is_public: true }],
      organization_seasons: [{ id: yearId, organization_id: groupId, label: "Temporada 2026",
        starts_at: "2026-01-01", ends_at: "2026-12-31", duration_months: 12 }],
      players: [{ id: playerId, full_name: "Martina", organization_id: groupId, current_rating: 1120, active: true, initial_rank: 1 }]
    }).client);
  });
  afterEach(() => vi.useRealTimers());

  it("ofrece períodos válidos para un enlace ajeno al grupo sin inventar puestos ni compartirlo", async () => {
    await renderRanking({ org, season: missingId });
    expect(screen.getByRole("heading", { name: "Temporada no disponible" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver temporada actual" })).toHaveAttribute("href", "/ranking?org=cancha");
    expect(screen.getByRole("link", { name: "Ver histórico" })).toHaveAttribute("href", "/ranking?org=cancha&season=all");
    expect(screen.queryByRole("button", { name: "Compartir ranking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("comparte desde la ficha el año actual con su identificador aunque se visite con otro filtro", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(await GroupsPage({ searchParams: Promise.resolve({ org, season: "all" }) }));
    fireEvent.click(screen.getByRole("button", { name: "Compartir ranking" }));
    const message = new URL(String(open.mock.calls[0][0])).searchParams.get("text")!;
    expect(message).toContain("Temporada 2026");
    const url = new URL(message.split("\n").at(-1)!);
    expect(url.searchParams.get("season")).toBe(yearId);
    expect(url.searchParams.get("org")).toBe(org);
  });

  it("muestra al jugador sin debut elegido desde el Top 5 y permite abrir su perfil en esa temporada", async () => {
    const group = render(await GroupsPage({ searchParams: Promise.resolve({ org }) }));
    const link = screen.getByRole("link", { name: /^Ver ranking de Martina/ }) as HTMLAnchorElement;
    const url = new URL(link.href);
    expect(url.pathname).toBe("/ranking");
    expect(url.searchParams.get("player")).toBe(playerId);
    group.unmount();
    const navigate = await renderRanking(Object.fromEntries(url.searchParams));
    expect(screen.getByRole("checkbox", { name: "Incluir inactivos" })).toBeChecked();
    const row = within(screen.getByRole("article"));
    expect(row.getByText("Sin debut")).toBeVisible();
    expect(row.getByText(/Incluimos inactivos/)).toBeVisible();
    expect(row.getByRole("link", { name: "Ver perfil de Martina" })).toHaveAttribute("href", `/players/${playerId}?org=cancha&season=${yearId}`);
    await navigate({ org });
    expect(screen.getByRole("checkbox", { name: "Incluir inactivos" })).not.toBeChecked();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("distingue el período del perfil del historial global y conserva el período al volver", async () => {
    render(await PlayerDetailPage({
      params: Promise.resolve({ id: playerId }),
      searchParams: Promise.resolve({ org, season: yearId })
    }));
    expect(screen.getByText("Temporada 2026")).toBeVisible();
    expect(screen.getByText("1000 puntos")).toBeVisible();
    expect(screen.queryByText(/1120/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver al ranking" })).toHaveAttribute("href", `/ranking?org=cancha&season=${yearId}&player=${playerId}`);
  });
});
