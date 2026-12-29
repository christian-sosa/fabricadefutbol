import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OrganizationSwitcher } from "@/components/layout/organization-switcher";

describe("OrganizationSwitcher", () => {
  it("encuentra un grupo propio por nombre sin tildes y evita el mensaje de búsqueda vacía", () => {
    const own = { id: "org-a", name: "Fútbol de los miércoles", slug: "semana" };
    render(<OrganizationSwitcher basePath="/ranking" organizations={[own]} quickOrganizations={[own]} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "miercoles" } });
    expect(screen.getByRole("link", { name: own.name })).toHaveAttribute("href", "/ranking?org=semana");
    expect(screen.queryByText(/No encontramos grupos/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "viernes" } });
    expect(screen.queryByRole("link", { name: own.name })).not.toBeInTheDocument();
    expect(screen.getByText(/No encontramos grupos/)).toBeVisible();
  });

  it("no repite en el buscador los grupos que ya muestra como propios", () => {
    render(
      <OrganizationSwitcher
        basePath="/groups"
        currentOrganizationSlug="grupo-a"
        organizations={[
          { id: "org-a", name: "Grupo A", slug: "grupo-a" },
          { id: "org-b", name: "Grupo B", slug: "grupo-b" },
          { id: "org-c", name: "Grupo C", slug: "grupo-c" }
        ]}
        quickOrganizations={[
          { id: "org-a", name: "Grupo A", slug: "grupo-a" },
          { id: "org-b", name: "Grupo B", slug: "grupo-b" }
        ]}
      />
    );

    expect(screen.getByText("Mis grupos")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Grupo A" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Grupo B" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Grupo C" })).toHaveLength(1);
  });

  it("muestra un estado vacio cuando todos los grupos publicos ya son propios", () => {
    render(
      <OrganizationSwitcher
        basePath="/groups"
        organizations={[
          { id: "org-a", name: "Grupo A", slug: "grupo-a" },
          { id: "org-b", name: "Grupo B", slug: "grupo-b" }
        ]}
        quickOrganizations={[
          { id: "org-a", name: "Grupo A", slug: "grupo-a" },
          { id: "org-b", name: "Grupo B", slug: "grupo-b" }
        ]}
      />
    );

    expect(screen.getByText("No hay otros grupos públicos por ahora.")).toBeInTheDocument();
  });
});
