import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MatchLineupEditor } from "@/components/admin/match-lineup-editor";

const original = [
  { participantId: "player:1", fullName: "Leo", rating: 1000, source: "player" as const, initialTeam: "A" as const },
  { participantId: "player:2", fullName: "Nico", rating: 1000, source: "player" as const, initialTeam: "B" as const },
  { participantId: "guest:3", fullName: "Lara", rating: 1000, source: "guest" as const, initialTeam: "OUT" as const, isSubstitute: true }
];

describe("cambios de convocatoria antes del partido", () => {
  it("conserva ausencias, banco y versión al reemplazar a un jugador del segundo equipo", async () => {
    const user = userEvent.setup();
    const action = vi.fn<(data: FormData) => Promise<{ error: string }>>(async () => ({ error: "El partido cambió. Revisá la convocatoria." }));
    render(<MatchLineupEditor action={action} existingParticipants={original} expectedVersion={3}
      availablePlayers={[{ id: "4", fullName: "Pablo", rating: 980 }]} />);
    const save = screen.getByRole("button", { name: "Guardar convocatoria" });
    expect(save).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Equipo de Nico"), "OUT");
    expect(screen.getByLabelText("Equipo del reemplazo")).toHaveValue("B");
    await user.click(screen.getByRole("button", { name: "Agregar" }));
    await user.click(save);
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    const data = action.mock.calls[0][0];
    expect(data.get("expectedVersion")).toBe("3");
    expect(JSON.parse(String(data.get("lineupPayload")))).toEqual({
      assignments: [{ participantId: "player:1", team: "A" }, { participantId: "player:2", team: "OUT" }, { participantId: "guest:3", team: "OUT" }],
      newPlayers: [{ playerId: "4", team: "B" }], newGuests: []
    });
    expect(data.has("scoreA")).toBe(false);
    expect(await screen.findByRole("alert")).toHaveTextContent("El partido cambió");
    expect(screen.getByLabelText("Equipo de Nico")).toHaveValue("OUT");
    expect(screen.getByLabelText("Equipo de Pablo")).toHaveValue("B");
  });

  it("distingue una baja de titular del suplente que sigue convocado sin equipo", async () => {
    const user = userEvent.setup();
    render(<MatchLineupEditor action={async () => ({ error: null })} existingParticipants={original}
      availablePlayers={[]} expectedVersion={1} />);
    const starter = screen.getByLabelText("Equipo de Leo");
    const substitute = screen.getByLabelText("Equipo de Lara");
    expect(substitute).toHaveDisplayValue("Sin equipo");
    expect(screen.getByText(/sigue convocado.*enlace.*WhatsApp/i)).toBeVisible();
    await user.selectOptions(substitute, "B");
    await user.selectOptions(substitute, "OUT");
    await user.selectOptions(starter, "OUT");
    expect(starter).toHaveDisplayValue("No juega");
    expect(substitute).toHaveDisplayValue("Sin equipo");
  });

  it("evita juntar a ambos arqueros o descartar un invitado incompleto", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async () => ({ error: null }));
    render(<MatchLineupEditor action={action} existingParticipants={original} availablePlayers={[]} expectedVersion={1}
      goalkeeperPlayerIds={["1", "2"]} />);
    await user.selectOptions(screen.getByLabelText("Equipo de Lara"), "B");
    await user.selectOptions(screen.getByLabelText("Equipo de Nico"), "A");
    const save = screen.getByRole("button", { name: "Guardar convocatoria" });
    expect(save).toBeDisabled();
    expect(screen.getByText(/arqueros deben quedar en equipos distintos/)).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Equipo de Nico"), "B");
    await user.selectOptions(screen.getByLabelText("Equipo de Nico"), "OUT");
    await user.click(screen.getByRole("button", { name: "Agregar invitado" }));
    await user.type(screen.getByLabelText("Nombre del invitado 1"), "Ana");
    expect(screen.getByLabelText("Equipo de Ana")).toHaveValue("B");
    expect(save).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Nivel de Ana" }), "3");
    expect(save).toBeEnabled();
  });
});
