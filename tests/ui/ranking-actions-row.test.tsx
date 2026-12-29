import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { RankingActionsRow } from "@/components/ranking/ranking-actions-row";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

vi.mock("@vercel/analytics", () => ({
  track: vi.fn()
}));

describe("RankingActionsRow", () => {
  it("mantiene compartir ranking en la misma fila de acciones que los filtros", () => {
    render(
      <RankingActionsRow
        baseUrl="https://example.test"
        currentSeason="current"
        groupName="La cantera de LQ"
        organizationSlug="la-cantera-de-lq"
        matchCount={3}
        seasons={[
          {
            id: "season-2026",
            label: "Temporada 2026",
            durationMonths: 12,
            startsAt: "2026-01-01",
            endsAt: "2026-12-31",
            status: "active"
          }
        ]}
      />
    );

    const filters = screen.getByRole("navigation", { name: "Filtrar temporada" });
    const shareButton = screen.getByRole("button", { name: "Compartir ranking" });

    expect(filters.parentElement).toContainElement(shareButton);
  });

  const activeId = "10000000-0000-4000-8000-000000002026";
  const closedId = "10000000-0000-4000-8000-000000002025";
  it("actualiza una sola vez el catálogo al recibir el primer resultado del año y comparte el nuevo período", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const toolbar = (matchCount: number, id = "current", currentSeason = "current") => (
      <StrictMode>
        <RankingActionsRow baseUrl="https://example.test" currentSeason={currentSeason} groupName="Viernes" organizationSlug="viernes"
          matchCount={matchCount} seasons={[
            { id, label: "Temporada 2026", startsAt: "2026-01-01", endsAt: "2026-12-31", durationMonths: 12, status: "active" },
            { id: closedId, label: "Temporada 2025", startsAt: "2025-01-01", endsAt: "2025-12-31", durationMonths: 12, status: "closed" }
          ]} />
      </StrictMode>
    );
    const { rerender } = render(toolbar(3, "current", "all"));
    rerender(toolbar(0));
    expect(refresh).not.toHaveBeenCalled();
    rerender(toolbar(1));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Compartir ranking" })).not.toBeInTheDocument();
    rerender(toolbar(2));
    rerender(toolbar(2, activeId));
    expect(refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Compartir ranking" }));
    const message = new URL(String(open.mock.calls[0][0])).searchParams.get("text")!;
    expect(new URL(message.split("\n").at(-1)!).searchParams.get("season")).toBe(activeId);
    expect(message).toContain("Temporada 2026");
  });

  it.each([
    ["current", activeId, "Temporada 2026"],
    ["all", "all", "Histórico"],
    [closedId, closedId, "Temporada 2025"]
  ])("comparte el período %s y el grupo que se ven en pantalla", (currentSeason, expected, label) => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<RankingActionsRow baseUrl="https://example.test" currentSeason={currentSeason} groupName="Mi grupo" organizationSlug="mi-grupo"
      matchCount={1} seasons={["2026", "2025"].map((year) => ({
        id: year === "2026" ? activeId : closedId, label: `Temporada ${year}`, startsAt: `${year}-01-01`, endsAt: `${year}-12-31`,
        durationMonths: 12, status: year === "2026" ? "active" : "closed"
      }))} />);
    fireEvent.click(screen.getByRole("button", { name: "Compartir ranking" }));
    const message = new URL(String(open.mock.calls[0][0])).searchParams.get("text")!;
    const ranking = new URL(message.split("\n").at(-1)!);
    expect(ranking.origin).toBe("https://example.test");
    expect(ranking.pathname).toBe("/ranking");
    expect(ranking.searchParams.get("org")).toBe("mi-grupo");
    expect(message).toContain(label);
    expect(ranking.searchParams.get("season")).toBe(expected);
    expect(ranking.searchParams.get("utm_source")).toBe("whatsapp");
    expect(screen.getByText("1 partido")).toBeVisible();
  });
});
