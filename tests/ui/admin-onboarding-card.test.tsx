import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { FirstMatchSteps } from "@/components/admin/first-match-steps";

const firstGroup = {
  organizationSlug: "viernes",
  initialModality: "6v6" as const,
  canWrite: true,
  playersCount: 10,
  hasDrafts: false,
  hasConfirmed: false
};

describe("primer partido del grupo", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("al cambiar la modalidad recalcula el paso y el enlace sin reenviar el formulario", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin?org=viernes");
    render(<FirstMatchSteps {...firstGroup} />);
    const select = screen.getByRole("combobox", { name: "¿Cuántos juegan?" });
    expect(screen.getByRole("link", { name: "Continuar: cargar jugadores" }))
      .toHaveAttribute("href", "/admin/players?view=new&modality=6v6&org=viernes");
    expect(screen.getByText(/10 de 12 jugadores/)).toBeVisible();
    await user.selectOptions(select, "5v5");
    expect(select).toHaveFocus();
    expect(window.location.search).toBe("?org=viernes&modality=5v5");
    expect(screen.getByRole("heading", { name: "Armá el primer partido" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Continuar: armar el primer partido" }))
      .toHaveAttribute("href", "/admin/matches/new?modality=5v5&org=viernes");
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Armá el primer partido");
    await user.selectOptions(select, "11v11");
    expect(screen.getByText(/10 de 22 jugadores/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Continuar: cargar jugadores" }))
      .toHaveAttribute("href", "/admin/players?view=new&modality=11v11&org=viernes");
  });

  it("una vez armado, continúa con el partido pendiente aunque falten jugadores en el plantel", () => {
    const { rerender } = render(<FirstMatchSteps {...firstGroup} hasDrafts draftId="borrador" />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continuar: confirmar equipos" }))
      .toHaveAttribute("href", "/admin/matches/borrador?org=viernes");
    rerender(<FirstMatchSteps {...firstGroup} hasDrafts draftId="borrador" hasConfirmed confirmedId="confirmado" />);
    expect(screen.getByRole("link", { name: "Continuar: ver el partido" }))
      .toHaveAttribute("href", "/admin/matches/confirmado?org=viernes");
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Compartí y cargá el resultado");
  });

  it("en lectura muestra el progreso sin ofrecer altas", () => {
    render(<FirstMatchSteps {...firstGroup} canWrite={false} playersCount={0} />);
    expect(screen.getByText("Solo lectura")).toBeVisible();
    expect(screen.getByText(/Para jugar 6 vs 6 necesitás 12 jugadores/)).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
