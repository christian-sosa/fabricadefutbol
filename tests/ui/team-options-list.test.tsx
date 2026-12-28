import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TeamOptionsList } from "@/components/matches/team-options-list";

function buildOption(optionNumber: number) {
  return {
    optionId: `option-${optionNumber}`,
    optionNumber,
    isConfirmed: false,
    ratingDiff: 0,
    ratingSumA: 2000,
    ratingSumB: 2000,
    teamA: [
      { id: "z", full_name: "Zeta", skill_level: 1, current_rating: 1050 },
      { id: "a", full_name: "Alberto", skill_level: 7, current_rating: 950 }
    ],
    teamB: [
      { id: "m", full_name: "María", skill_level: 2, current_rating: 1000 },
      { id: "b", full_name: "Bruno", skill_level: 5, current_rating: 1000 }
    ]
  };
}

describe("TeamOptionsList", () => {
  const options = [
    buildOption(1),
    {
      ...buildOption(2), ratingDiff: 90, ratingSumA: 2090,
      teamA: [
        { id: "m", full_name: "María", skill_level: 2, current_rating: 1040 },
        { id: "z", full_name: "Zeta", skill_level: 1, current_rating: 1050 }
      ],
      teamB: [buildOption(1).teamA[1], buildOption(1).teamB[1]]
    },
    { ...buildOption(3), ratingDiff: 220, ratingSumB: 2220 }
  ];

  it("compara el balance de tres opciones y muestra sólo los equipos de la seleccionada", async () => {
    const user = userEvent.setup();
    render(<TeamOptionsList options={options} confirmAction={vi.fn()} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    const first = screen.getByRole("button", { name: "Opción 1", pressed: true });
    const second = screen.getByRole("button", { name: "Opción 2", pressed: false });
    expect(first).toHaveAccessibleDescription("Parejo perfecto");
    expect(second).toHaveAccessibleDescription("Buen balance");
    expect(screen.getByRole("button", { name: "Opción 3" })).toHaveAccessibleDescription("Para revisar");
    expect(screen.getByText("Sin ventaja clara")).toBeVisible();
    expect(screen.getByRole("list", { name: "Negro" })).toHaveTextContent("Alberto");
    await user.click(second);
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Leve ventaja para Negro")).toBeVisible();
    expect(screen.getByRole("list", { name: "Negro" })).toHaveTextContent("María");
    expect(screen.getByRole("list", { name: "Blanco" })).toHaveTextContent("Alberto");
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    const submit = screen.getByRole("button", { name: "Confirmar esta opción" });
    expect(submit).toBeEnabled();
    expect(submit).toHaveAccessibleDescription("Opción 2");
  });

  it("oculta todos los balances al comparar y restaura el orden deportivo de la selección", async () => {
    const user = userEvent.setup();
    render(<TeamOptionsList options={options} />);
    const toggle = screen.getByRole("button", { name: "Ocultar niveles" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Mostrar niveles" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Niveles ocultos");
    for (const [number, firstA, firstB] of [[1, "Alberto", "Bruno"], [2, "María", "Alberto"]] as const) {
      await user.click(screen.getByRole("button", { name: `Opción ${number}` }));
      expect(screen.queryByText(/Nivel \d|Viene bien|Viene mal/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Parejo perfecto|Buen balance|Para revisar|Sin ventaja clara|ventaja para/)).not.toBeInTheDocument();
      for (const button of screen.getAllByRole("button", { name: /^Opción / })) {
        expect(button).not.toHaveAccessibleDescription();
      }
      expect(within(screen.getByRole("list", { name: "Negro" })).getAllByRole("listitem")[0]).toHaveTextContent(firstA);
      expect(within(screen.getByRole("list", { name: "Blanco" })).getAllByRole("listitem")[0]).toHaveTextContent(firstB);
    }

    await user.click(screen.getByRole("button", { name: "Mostrar niveles" }));
    expect(screen.getByText("Nivel 1 - Estrella")).toBeVisible();
    expect(screen.getByText("+ Viene bien")).toBeVisible();
    expect(screen.getByText("Parejo perfecto")).toBeVisible();
    expect(screen.getByRole("button", { name: "Opción 2", pressed: true })).toHaveAccessibleDescription("Buen balance");
    expect(within(screen.getByRole("list", { name: "Negro" })).getAllByRole("listitem")[0]).toHaveTextContent("Zeta");
    expect(within(screen.getByRole("list", { name: "Blanco" })).getAllByRole("listitem")[0]).toHaveTextContent("Bruno");
  });

  it("conserva los nombres al cambiar con teclado, envía sólo la opción elegida y bloquea cambios pendientes", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const confirmAction = vi.fn<(data: FormData) => Promise<void>>(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<TeamOptionsList confirmAction={confirmAction} options={options} />);
    await user.click(screen.getByText("Personalizar nombres (opcional)"));
    await user.type(screen.getByLabelText("Nombre del primer equipo"), "Los del barrio");
    await user.type(screen.getByLabelText("Nombre del segundo equipo"), "Los del club de amigos");
    const second = screen.getByRole("button", { name: "Opción 2" });
    second.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Leve ventaja para Los del barrio")).toBeVisible();
    expect(screen.getByRole("list", { name: "Los del club de amigos" })).toHaveTextContent("Alberto");
    await user.click(screen.getByRole("button", { name: "Ocultar niveles" }));
    expect(confirmAction).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nombre del primer equipo")).toHaveValue("Los del barrio");
    expect(screen.getByLabelText("Nombre del segundo equipo")).toHaveValue("Los del club de amigos");
    await user.click(screen.getByRole("button", { name: "Confirmar esta opción" }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect([...confirmAction.mock.calls[0][0].entries()]).toEqual([
      ["optionId", "option-2"], ["teamALabel", "Los del barrio"], ["teamBLabel", "Los del club de amigos"]
    ]);
    expect(screen.getByRole("button", { name: "Confirmando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Opción 3" })).toBeDisabled();
    expect(screen.getByLabelText("Nombre del primer equipo")).toBeDisabled();
    await act(async () => { finish(); });
    expect(screen.getByRole("button", { name: "Confirmar esta opción" })).toBeEnabled();
  });

  it("al regenerar descarta el ID anterior, mantiene la privacidad y confirma una propuesta vigente", async () => {
    const user = userEvent.setup();
    const confirmAction = vi.fn();
    const view = render(<TeamOptionsList options={options} confirmAction={confirmAction} />);
    await user.click(screen.getByRole("button", { name: "Opción 3" }));
    await user.click(screen.getByRole("button", { name: "Ocultar niveles" }));
    const fresh = options.map((option) => ({ ...option, optionId: `new-${option.optionNumber}` }));
    view.rerender(<TeamOptionsList options={fresh} confirmAction={confirmAction} />);
    expect(screen.getByRole("button", { name: "Opción 1", pressed: true })).toBeVisible();
    expect(screen.getByRole("button", { name: "Mostrar niveles", pressed: true })).toBeVisible();
    expect(screen.queryByText(/Nivel \d|Parejo perfecto/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar esta opción" }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect((confirmAction.mock.calls[0][0] as FormData).get("optionId")).toBe("new-1");
  });

  it("mantiene la opción confirmada visible sin volver a ofrecer confirmación", async () => {
    const user = userEvent.setup();
    render(<TeamOptionsList confirmAction={vi.fn()} options={[{ ...buildOption(1), isConfirmed: true }]} />);
    await user.click(screen.getByRole("button", { name: "Ocultar niveles" }));

    expect(screen.getByText("Confirmada")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar esta opción" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });

  it("muestra el estado vacío sin un control que no tenga opciones para ocultar", () => {
    render(<TeamOptionsList options={[]} />);

    expect(screen.getByText("No hay opciones generadas para este partido.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
