import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminSubnav } from "@/components/admin/admin-subnav";

const navigationState = vi.hoisted(() => ({
  pathname: "/admin",
  searchParams: new URLSearchParams()
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useSearchParams: () => navigationState.searchParams
}));

describe("AdminSubnav", () => {
  beforeEach(() => {
    navigationState.pathname = "/admin";
    navigationState.searchParams = new URLSearchParams();
  });

  it("no muestra subpanel de contexto en la entrada general de admin", () => {
    const { container } = render(<AdminSubnav />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("Contexto grupos")).not.toBeInTheDocument();
    expect(screen.queryByText("Grupo actual")).not.toBeInTheDocument();
  });

  it("muestra navegacion de grupo sin repetir el encabezado de grupo actual", () => {
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a" });

    render(<AdminSubnav />);

    expect(screen.queryByText("Grupo actual")).not.toBeInTheDocument();
    expect(screen.queryByText("Contexto grupos")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Jugadores" })).toHaveAttribute(
      "href",
      "/admin/players?org=grupo-a"
    );
    expect(screen.getByRole("link", { name: "Partidos" })).toHaveAttribute(
      "href",
      "/admin/matches?org=grupo-a"
    );
    expect(screen.getByRole("link", { name: "Admins" })).toHaveAttribute(
      "href",
      "/admin/admins?org=grupo-a"
    );
    expect(screen.queryByRole("link", { name: "Nuevo partido" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Facturacion" })).not.toBeInTheDocument();
  });

  it("mantiene Admins activo en la pantalla de equipo administrador", () => {
    navigationState.pathname = "/admin/admins";
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a" });

    render(<AdminSubnav />);

    expect(screen.getByRole("link", { name: "Admins" })).toHaveAttribute(
      "href",
      "/admin/admins?org=grupo-a"
    );
    expect(screen.getByRole("link", { name: "Admins" })).toHaveAttribute("aria-current", "page");
  });

  it("vuelve al resumen con la modalidad elegida al cargar el plantel", () => {
    navigationState.pathname = "/admin/players";
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a", modality: "5v5" });
    render(<AdminSubnav />);
    expect(screen.getByRole("link", { name: "Resumen" })).toHaveAttribute("href", "/admin?modality=5v5&org=grupo-a");
  });

  it("mantiene Partidos activo cuando se crea un partido nuevo", () => {
    navigationState.pathname = "/admin/matches/new";
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a" });

    render(<AdminSubnav />);

    expect(screen.getByRole("link", { name: "Partidos" })).toHaveAttribute(
      "href",
      "/admin/matches?org=grupo-a"
    );
    expect(screen.getByRole("link", { name: "Partidos" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "Nuevo partido" })).not.toBeInTheDocument();
  });

  it("mantiene Canchas activo y conserva el grupo al administrar sus canchas", () => {
    navigationState.pathname = "/admin/venues";
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a" });

    render(<AdminSubnav />);

    expect(screen.getByRole("link", { name: "Canchas" })).toHaveAttribute("href", "/admin/venues?org=grupo-a");
    expect(screen.getByRole("link", { name: "Canchas" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Partidos" })).not.toHaveAttribute("aria-current");
  });

  it("mantiene Goleadores activo y conserva el grupo en su historial privado", () => {
    navigationState.pathname = "/admin/scorers";
    navigationState.searchParams = new URLSearchParams({ org: "grupo-a" });

    render(<AdminSubnav />);

    expect(screen.getByRole("link", { name: "Goleadores" })).toHaveAttribute("href", "/admin/scorers?org=grupo-a");
    expect(screen.getByRole("link", { name: "Goleadores" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Partidos" })).not.toHaveAttribute("aria-current");
  });
});
