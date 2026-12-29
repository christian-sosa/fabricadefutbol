import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { GroupSeasonHeader } from "@/components/groups/group-season-header";
import { OrganizationPublicNav } from "@/components/layout/organization-public-nav";

describe("OrganizationPublicNav", () => {
  it("conserva el grupo seleccionado en los accesos publicos", () => {
    render(<OrganizationPublicNav organizationKey="grupo-a" />);

    expect(screen.getByRole("link", { name: "Grupo" })).toHaveAttribute("href", "/groups?org=grupo-a");
    expect(screen.getByRole("link", { name: "Ranking" })).toHaveAttribute("href", "/ranking?org=grupo-a");
    expect(screen.getByRole("link", { name: "Historial" })).toHaveAttribute("href", "/matches?org=grupo-a");
    expect(screen.getByRole("link", { name: "Próximos" })).toHaveAttribute("href", "/upcoming?org=grupo-a");
  });

  it("marca como activa la seccion actual", () => {
    render(<OrganizationPublicNav currentPath="/matches/partido-a" organizationKey="grupo-a" />);

    expect(screen.getByRole("link", { name: "Historial" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Ranking" })).not.toHaveAttribute("aria-current");
  });

  it.each([
    { page: "/matches", season: "all" },
    { page: "/ranking", season: "9f10c1e5-6e8b-4b82-87d8-3257351af7c8" }
  ] as const)("conserva la temporada elegida entre ranking e historial desde $page con $season", ({ page, season }) => {
    render(<>
      <OrganizationPublicNav currentPath={page} organizationKey="grupo-a" season={season} />
      <GroupSeasonHeader page={page} group={{ slug: "grupo-a", name: "Grupo A" }} season={season}>{null}</GroupSeasonHeader>
    </>);

    for (const label of ["Contenido del grupo", "Estadísticas del grupo"]) {
      const nav = within(screen.getByRole("navigation", { name: label }));
      const ranking = new URL(nav.getByRole("link", { name: "Ranking" }).getAttribute("href")!, window.location.href);
      expect(ranking.pathname).toBe("/ranking");
      expect(ranking.searchParams.get("org")).toBe("grupo-a");
      expect(ranking.searchParams.get("season")).toBe(season);
      const history = new URL(nav.getByRole("link", { name: "Historial" }).getAttribute("href")!, window.location.href);
      expect(history.pathname).toBe("/matches");
      expect(history.searchParams.get("org")).toBe("grupo-a");
      expect(history.searchParams.get("season")).toBe(season);
      expect(nav.getByRole("link", { name: page === "/matches" ? "Historial" : "Ranking" })).toHaveAttribute("aria-current", "page");
    }
    expect(screen.getByRole("link", { name: "Grupo" })).toHaveAttribute("href", "/groups?org=grupo-a");
    expect(screen.getByRole("link", { name: "Próximos" })).toHaveAttribute("href", "/upcoming?org=grupo-a");
    expect(screen.getByRole("link", { name: "Próximos" })).not.toHaveAttribute("aria-current");
  });

  it.each(["current", "2026"])("omite un período actual o inválido (%s)", (season) => {
    render(<OrganizationPublicNav currentPath="/ranking" organizationKey="grupo-a" season={season} />);
    expect(screen.getByRole("link", { name: "Historial" })).toHaveAttribute("href", "/matches?org=grupo-a");
  });

  it("no arrastra una temporada a un grupo sin identificar", () => {
    render(<OrganizationPublicNav currentPath="/matches" season="9f10c1e5-6e8b-4b82-87d8-3257351af7c8" />);
    expect(screen.getByRole("link", { name: "Ranking" })).toHaveAttribute("href", "/ranking");
  });

  it("abre el ranking actual desde la ficha del grupo", () => {
    render(<OrganizationPublicNav currentPath="/groups" organizationKey="grupo-a" season="all" />);
    expect(screen.getByRole("link", { name: "Ranking" })).toHaveAttribute("href", "/ranking?org=grupo-a");
  });
});
