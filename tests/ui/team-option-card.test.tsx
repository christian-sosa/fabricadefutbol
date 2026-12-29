import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TeamOptionCard } from "@/components/matches/team-option-card";

function buildGuests(team: string) {
  return Array.from({ length: 5 }, (_, index) => ({
    id: `${team}-${index + 1}`,
    full_name: `${team} ${index + 1}`,
    current_rating: 1000,
    is_guest: true
  }));
}

describe("TeamOptionCard", () => {
  it("muestra preferencias con niveles ocultos y prioriza al arquero elegido", () => {
    const props = {
      optionId: "positions-option", optionNumber: 1, ratingDiff: 0, ratingSumA: 2000, ratingSumB: 2000, isConfirmed: false,
      teamA: [
        { id: "defender", full_name: "Defensor", current_rating: 1000, skill_level: 2, preferred_position: "DEF" as const, secondary_position: "MID" as const },
        { id: "keeper", full_name: "Tomás", current_rating: 1000, skill_level: 2, preferred_position: "FWD" as const }
      ],
      teamB: [{ id: "guest", full_name: "Refuerzo", current_rating: 1000, is_guest: true }]
    };
    const { rerender } = render(<TeamOptionCard {...props} hideLevels showPositions goalkeeperPlayerIds={["keeper"]} />);
    expect(screen.getByText("Preferida: Defensor")).toBeInTheDocument();
    expect(screen.getByText("Secundaria: Mediocampista")).toBeInTheDocument();
    expect(screen.getByText("Arquero elegido para este partido")).toBeInTheDocument();
    expect(screen.getByText("Arquero").closest("li")).toHaveTextContent("Tomás");
    expect(screen.queryByText("Preferida: Delantero")).not.toBeInTheDocument();
    expect(screen.getByText("Sin posición guardada")).toBeInTheDocument();
    expect(screen.queryByText("Nivel 2 - Figura")).not.toBeInTheDocument();
    rerender(<TeamOptionCard {...props} goalkeeperPlayerIds={["keeper"]} />);
    expect(screen.getByText("Arquero elegido para este partido")).toBeInTheDocument();
    expect(screen.getByText("Arquero")).toBeVisible();
    expect(screen.queryByText("Preferida: Defensor")).not.toBeInTheDocument();
    expect(screen.queryByText("Secundaria: Mediocampista")).not.toBeInTheDocument();
    expect(screen.queryByText("Sin posición guardada")).not.toBeInTheDocument();
  });

  it("permite nombrar los equipos dentro de la opcion antes de confirmarla", () => {
    render(
      <TeamOptionCard
        confirmAction={vi.fn()}
        isConfirmed={false}
        optionId="option-1"
        optionNumber={1}
        ratingDiff={100}
        ratingSumA={1000}
        ratingSumB={1100}
        teamA={buildGuests("Negro")}
        teamALabel="Negro"
        teamB={buildGuests("Blanco")}
        teamBLabel="Blanco"
      />
    );

    expect(screen.getByLabelText("Nombre del primer equipo")).toHaveAttribute("name", "teamALabel");
    expect(screen.getByLabelText("Nombre del segundo equipo")).toHaveAttribute("name", "teamBLabel");
    expect(screen.getByPlaceholderText("Negro")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Blanco")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar esta opción" })).toBeInTheDocument();
  });

  it("muestra el balance de equipos con texto humano en lugar de totales internos", () => {
    render(
      <TeamOptionCard
        isConfirmed={false}
        optionId="option-1"
        optionNumber={1}
        ratingDiff={100}
        ratingSumA={1000}
        ratingSumB={1100}
        teamA={buildGuests("Negro")}
        teamALabel="Negro"
        teamB={buildGuests("Blanco")}
        teamBLabel="Blanco"
      />
    );

    expect(screen.getByText("Muy parejo")).toBeInTheDocument();
    expect(screen.getByText("Apenas inclina para Blanco")).toBeInTheDocument();
    expect(screen.queryByText(/Balance Negro/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Balance Blanco/i)).not.toBeInTheDocument();
    expect(screen.queryByText("1000")).not.toBeInTheDocument();
    expect(screen.queryByText("1100")).not.toBeInTheDocument();
  });

  it("marca una opcion sin ventaja cuando ambos equipos quedan iguales", () => {
    render(
      <TeamOptionCard
        isConfirmed
        optionId="option-2"
        optionNumber={2}
        ratingDiff={0}
        ratingSumA={1000}
        ratingSumB={1000}
        teamA={buildGuests("Negro")}
        teamALabel="Negro"
        teamB={buildGuests("Blanco")}
        teamBLabel="Blanco"
      />
    );

    expect(screen.getByText("Parejo perfecto")).toBeInTheDocument();
    expect(screen.getByText("Sin ventaja clara")).toBeInTheDocument();
  });

  it("omite el balance original cuando ya se guardó una convocatoria para la opción confirmada", () => {
    render(
      <TeamOptionCard
        isConfirmed
        hasSavedLineup
        optionId="updated"
        optionNumber={1}
        ratingDiff={0}
        ratingSumA={1000}
        ratingSumB={1000}
        teamA={[{ id: "1", full_name: "Leo", current_rating: 1050, skill_level: 2 }]}
        teamB={[{ id: "2", full_name: "Nico", current_rating: 980, skill_level: 4 }]}
      />
    );
    expect(screen.queryByText("Parejo perfecto")).not.toBeInTheDocument();
    expect(screen.queryByText("Sin ventaja clara")).not.toBeInTheDocument();
    expect(screen.getByText("Leo")).toBeVisible();
    expect(screen.getByText("Nico")).toBeVisible();
    expect(screen.getByText("Nivel 2 - Figura")).toBeVisible();
  });

  it("ordena cada equipo por nivel y muestra la tendencia sin puntajes internos", () => {
    render(
      <TeamOptionCard
        isConfirmed={false}
        optionId="option-3"
        optionNumber={3}
        ratingDiff={20}
        ratingSumA={3000}
        ratingSumB={3020}
        teamA={[
          {
            id: "player-mid",
            full_name: "Medio",
            current_rating: 1000,
            skill_level: 4
          },
          {
            id: "player-best",
            full_name: "Mejor",
            current_rating: 1050,
            skill_level: 2
          },
          {
            id: "player-low",
            full_name: "Bajo",
            current_rating: 950,
            skill_level: 7
          }
        ]}
        teamALabel="Negro"
        teamB={buildGuests("Blanco")}
        teamBLabel="Blanco"
      />
    );

    const teamAItems = screen.getAllByRole("listitem").slice(0, 3);
    expect(teamAItems[0]).toHaveTextContent("Mejor");
    expect(teamAItems[1]).toHaveTextContent("Medio");
    expect(teamAItems[2]).toHaveTextContent("Bajo");
    expect(screen.getByText("Nivel 2 - Figura")).toBeInTheDocument();
    expect(screen.getByText("+ Viene bien")).toBeInTheDocument();
    expect(screen.getByText("- Viene mal")).toBeInTheDocument();
    expect(screen.queryByText("1050")).not.toBeInTheDocument();
    expect(screen.queryByText("1000")).not.toBeInTheDocument();
    expect(screen.queryByText("950")).not.toBeInTheDocument();
  });

  it("oculta niveles, tendencias y balance sin revelar el nivel por el orden de los jugadores", () => {
    const teamA = [
      { id: "player-z", full_name: "Zeta", current_rating: 1050, skill_level: 1 },
      { id: "player-a", full_name: "Álvaro", current_rating: 950, skill_level: 7 },
      { id: "guest", full_name: "Invitado especial", current_rating: 1050, skill_level: 0.5, is_guest: true }
    ];
    render(
      <TeamOptionCard
        hideLevels
        isConfirmed
        optionId="option-hidden"
        optionNumber={1}
        ratingDiff={300}
        ratingSumA={3000}
        ratingSumB={3300}
        teamA={teamA}
        teamB={[]}
      />
    );

    const playerRows = screen.getAllByRole("listitem");
    expect(playerRows[0]).toHaveTextContent("Álvaro");
    expect(playerRows[1]).toHaveTextContent("Invitado especial");
    expect(playerRows[2]).toHaveTextContent("Zeta");
    expect(screen.queryByText(/Nivel \d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/mejor que Estrella/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Viene bien|Viene mal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Para revisar|bastante m[aá]s fuerte/)).not.toBeInTheDocument();
    expect(screen.getByText("Invitado", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Confirmada")).toBeInTheDocument();
    expect(teamA.map((player) => player.id)).toEqual(["player-z", "player-a", "guest"]);
  });
});
