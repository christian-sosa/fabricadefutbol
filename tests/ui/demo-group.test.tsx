import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DemoGroup } from "@/app/demo/demo-group";

describe("demo de Grupos", () => {
  it("muestra el mensaje y el efecto de jugar con la opción elegida sin modificar la demo original", async () => {
    const user = userEvent.setup();
    render(<DemoGroup />);
    await user.click(screen.getByRole("button", { name: "Vista previa de WhatsApp" }));
    const preview = screen.getByRole("region", { name: "Vista previa de WhatsApp" });
    expect(preview).toHaveTextContent("20:00 hs · Cancha del barrio");
    expect(preview).toHaveTextContent("Juan, Nicolás, Diego, Martín, Agustín, Fede");
    await user.click(screen.getByRole("button", { name: "Ver otra opción de equipos" }));
    expect(preview).toHaveTextContent("Juan, Lucas, Diego, Santi, Agustín, Gonzalo");
    expect(within(preview).queryByRole("link")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Cargar resultado de ejemplo/ }));
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(within(rows[1]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Nicolás", "1020", "+10", "0", "2", "2", "0"]);
    expect(within(screen.getByRole("row", { name: /Lucas/ })).getByText("980")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Historial" }));
    expect(screen.getByText("Equipo A 1 — 2 Equipo B")).toBeInTheDocument();
    expect(screen.getByText(/Juan, Lucas, Diego, Santi, Agustín, Gonzalo/)).toBeInTheDocument();
    expect(screen.getByText("Equipo A 3 — 2 Equipo B")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Próximo partido" }));
    expect(screen.queryByRole("button", { name: /Cargar resultado de ejemplo/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reiniciar demo" }));
    expect(screen.getByText(/Opción 1 de ejemplo/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ranking" }));
    expect(within(screen.getByRole("row", { name: /Nicolás/ })).getByText("1010")).toBeInTheDocument();
  });

  it("reinicia desde Historial sin borrar el partido original ni dejar el simulado", async () => {
    const user = userEvent.setup();
    render(<DemoGroup />);
    await user.click(screen.getByRole("button", { name: "Ver otra opción de equipos" }));
    await user.click(screen.getByRole("button", { name: /Cargar resultado de ejemplo/ }));
    await user.click(screen.getByRole("button", { name: "Historial" }));
    expect(screen.getByText("Equipo A 1 — 2 Equipo B")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reiniciar demo" }));
    expect(screen.getByText(/Opción 1 de ejemplo/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Historial" }));
    expect(screen.queryByText("Equipo A 1 — 2 Equipo B")).not.toBeInTheDocument();
    expect(screen.getByText("Equipo A 3 — 2 Equipo B")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reiniciar demo" })).not.toBeInTheDocument();
  });

  it("permite probar otra opción y consultar el historial coherente con los jugadores", async () => {
    const user = userEvent.setup();
    render(<DemoGroup />);
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    const initialFirstTeam = within(screen.getAllByRole("list")[0]).getAllByRole("listitem").map((item) => item.textContent);
    await user.click(screen.getByRole("button", { name: "Ver otra opción de equipos" }));
    expect(screen.getByText(/Opción 2 de ejemplo/)).toBeInTheDocument();
    expect(within(screen.getAllByRole("list")[0]).getAllByRole("listitem").map((item) => item.textContent)).not.toEqual(initialFirstTeam);
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    await user.click(screen.getByRole("button", { name: "Ranking" }));
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(13);
    expect(within(rows[1]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Juan", "1010", "1", "1", "1", "0"]);
    expect(within(rows[2]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Nicolás", "1010", "0", "1", "1", "0"]);
    await user.click(screen.getByRole("button", { name: "Historial" }));
    expect(screen.getByText("Equipo A 3 — 2 Equipo B")).toBeInTheDocument();
    expect(screen.getByText("Figura: Juan")).toBeInTheDocument();
    expect(screen.getByText(/no suma puntos/)).toBeInTheDocument();
  });
});
