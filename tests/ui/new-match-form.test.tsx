import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

vi.mock("@/app/admin/(panel)/form-actions", () => ({
  createMatchFormAction: vi.fn(async () => ({ error: null }))
}));

import { NewMatchForm } from "@/components/admin/new-match-form";
import { createMatchFormAction } from "@/app/admin/(panel)/form-actions";

const DEFAULT_SCHEDULED_DATE = "2026-05-05";

function buildPlayers(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `player-${index + 1}`,
    full_name: `Jugador ${index + 1}`,
    current_rating: 1000 - index * 10,
    initial_rank: index + 1,
    skill_level: Math.min(7, Math.floor(index / 2) + 1),
    display_order: index + 1
  }));
}

function getCheckbox(container: HTMLElement, name: string, value: string) {
  const element = container.querySelector(
    `input[name="${name}"][value="${value}"]`
  ) as HTMLInputElement | null;

  if (!element) {
    throw new Error(`No se encontro ${name}=${value}`);
  }

  return element;
}

describe("NewMatchForm", () => {
  it("reemplazar un titular en manual conserva los otros nueve equipos asignados y los nombres", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(11).map(player => ({...player, current_rating: 1000, skill_level: 5}));
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: players.slice(0, 10).map(player => player.id), goalkeeperPlayerIds: [], guests: [] }} />);
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));
    await user.type(screen.getByLabelText("Nombre del primer equipo"), "Rayados");
    const assignments = () => JSON.parse(String(new FormData(container.querySelector("form")!).get("manualAssignmentsPayload"))) as
      Array<{participantId: string; team: string}>;
    const before = assignments();
    await user.click(screen.getByRole("button", { name: "Editar convocatoria" }));
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 11" }));
    expect(assignments()).toHaveLength(10);
    expect(assignments()).toEqual(expect.arrayContaining(before.map(player =>
      player.participantId === "player:player-1" ? { ...player, participantId: "player:player-11" } : player)));
    expect(screen.getByRole("group", {name: "Equipo Rayados"})).toBeVisible();
  });

  it("bloquea la convocatoria y los intercambios durante el envío y reintenta la misma distribución si falla", async () => {
    const user = userEvent.setup();
    let fail!: () => void;
    const create = vi.mocked(createMatchFormAction).mockClear();
    create.mockImplementationOnce(() => new Promise(resolve => { fail = () => resolve({ error: "Intentá otra vez." }); }));
    const players = buildPlayers(10);
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: players.map(player => player.id), goalkeeperPlayerIds: [], scheduledTime: "21:00", guests: [] }} />);
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));
    const swap = screen.getByRole("button", { name: "Intercambiar a Jugador 1" });
    const submit = screen.getByRole("button", { name: "Crear partido con equipos manuales" });
    await user.click(submit);
    expect(create).toHaveBeenCalledOnce();
    expect(swap).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Juega Jugador 3" })).toBeDisabled();
    await act(async () => { fail(); });
    expect(screen.getByRole("alert")).toHaveTextContent("Intentá otra vez.");
    expect(swap).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    const [first, retry] = create.mock.calls;
    expect(JSON.parse(String(first[0].get("manualAssignmentsPayload")))).toHaveLength(10);
    expect([...retry[0].entries()]).toEqual([...first[0].entries()]);
    create.mockClear();
  });

  it("al buscar con Enter sólo convoca una coincidencia única y nunca desmarca al repetir", async () => {
    const user = userEvent.setup();
    const create = vi.mocked(createMatchFormAction).mockClear();
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />);
    const search = screen.getByLabelText("Buscar jugador");
    await user.type(search, "Jugador 1{Enter}");
    expect(screen.getByRole("checkbox", { name: "Juega Jugador 1" })).not.toBeChecked();
    await user.type(search, "0{Enter}");
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    await user.type(search, "Jugador 10{Enter}");
    expect(screen.getByRole("checkbox", { name: "Juega Jugador 10" })).toBeChecked();
    expect(create).not.toHaveBeenCalled();
  });

  it("al actualizar el plantel, sólo cuenta arqueros que siguen disponibles y permite reemplazarlos", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(11);
    const props = { organizationId: "org-1", defaultScheduledDate: DEFAULT_SCHEDULED_DATE, requestId: "mismo-borrador",
      initialValues: { modality: "5v5" as const, playerIds: players.slice(0, 10).map(player => player.id),
        goalkeeperPlayerIds: ["player-1", "player-2"], guests: [] } };
    const { container, rerender } = render(<NewMatchForm {...props} players={players} />);
    rerender(<NewMatchForm {...props} players={players.slice(1)} />);
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 11" }));
    const submit = screen.getByRole("button", { name: "Crear partido y generar equipos" });
    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Elegiste un arquero");
    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 11" }));
    expect(submit).toBeEnabled();
    const payload = new FormData(container.querySelector("form")!);
    expect(payload.getAll("goalkeeperPlayerIds")).toEqual(["player-2", "player-11"]);
    expect(payload.get("requestId")).toBe("mismo-borrador");
  });

  it("el reparto manual inicial separa arqueros y reparte los niveles en lugar de dividir el ranking al medio", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(10).map((player, index) => ({ ...player, current_rating: 1000, skill_level: index < 4 ? 1 : 7 }));
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: players.map(player => player.id), goalkeeperPlayerIds: ["player-1", "player-2"], guests: [] }} />);
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));
    expect(screen.getByRole("button", { name: "Crear partido con equipos manuales" })).toBeEnabled();
    const assignments = JSON.parse(String(new FormData(container.querySelector("form")!).get("manualAssignmentsPayload"))) as
      Array<{participantId: string; team: string}>;
    for (const team of ["A", "B"]) {
      const side = assignments.filter(row => row.team === team).map(row => row.participantId);
      expect(side).toHaveLength(5);
      expect(side.filter(id => ["player:player-1", "player:player-2"].includes(id))).toHaveLength(1);
      expect(side.filter(id => ["player:player-3", "player:player-4"].includes(id))).toHaveLength(1);
    }
    expect(screen.getByText("Parejo perfecto")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Intercambiar a Jugador 3" }));
    await user.click(screen.getByRole("button", { name: "Intercambiar a Jugador 6" }));
    expect(screen.queryByText("Parejo perfecto")).not.toBeInTheDocument();
    expect(screen.getByText("Para revisar")).toBeVisible();
    expect(screen.getByText(/Blanco queda bastante más fuerte/)).toBeVisible();
  });

  it("convoca de una vez sólo los resultados que caben y conserva los ya elegidos fuera del filtro", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(11);
    players[9].full_name = "Juan";
    players[10].full_name = "Raúl";
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: ["player-10"], goalkeeperPlayerIds: [], guests: [] }} />);
    expect(screen.queryByRole("button", { name: /Convocar a los/ })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Buscar jugador"), "Jugador");
    await user.click(screen.getByRole("button", { name: "Convocar a los 9" }));
    expect(screen.getByRole("button", { name: "Crear partido y generar equipos" })).toBeEnabled();
    expect(new FormData(container.querySelector("form")!).getAll("playerIds")).toEqual(players.slice(0, 10).map(player => player.id));
  });

  it("convoca un plantel exacto de una vez y permite deshacer sin dejar arqueros ocultos", async () => {
    const user = userEvent.setup();
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} defaultModality="5v5" />);
    const selected = () => new FormData(container.querySelector("form")!).getAll("playerIds");
    await user.click(screen.getByRole("button", { name: "Convocar a los 10" }));
    expect(selected()).toHaveLength(10);
    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 1" }));
    await user.click(screen.getByRole("button", { name: "Quitar a todos" }));
    expect(selected()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Convocar a los 10" }));
    expect(screen.getByRole("checkbox", { name: "Arquero Jugador 1" })).not.toBeChecked();
    await user.selectOptions(screen.getByLabelText("Modalidad"), "6v6");
    expect(screen.queryByRole("button", { name: "Convocar a los 10" })).not.toBeInTheDocument();
  });

  it("actualiza canchas y posiciones al volver de su administración y conserva el borrador", async () => {
    router.refresh.mockClear();
    const user = userEvent.setup();
    const players = buildPlayers(3).map((player) => ({ ...player, preferred_position: "DEF" as const }));
    const props = {
      defaultScheduledDate: DEFAULT_SCHEDULED_DATE, organizationId: "org-1", players, requestId: "original-request",
      venues: [{ id: "venue-1", name: "Cancha nueva" }],
      initialValues: { modality: "9v9" as const, playerIds: ["player-1", "player-2"], goalkeeperPlayerIds: [], guests: [],
        substituteAssignments: [{ participantId: "player:player-2", team: null }] }
    };
    const { container, rerender, unmount } = render(<NewMatchForm {...props} />);
    await user.selectOptions(screen.getByLabelText("Modalidad"), "10v10");
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 3" }));
    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 1" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Jugador 2" }), "B");
    await user.selectOptions(screen.getByLabelText("Cancha"), "venue-1");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-11-05" } });
    fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "21:30" } });
    await user.click(screen.getByRole("button", { name: "Agregar invitado" }));
    await user.type(screen.getByPlaceholderText("Nombre invitado #1"), "Refuerzo");
    await user.selectOptions(screen.getByLabelText("Nivel de Refuerzo"), "2");
    const draftEntries = [...new FormData(container.querySelector("form")!).entries()];

    fireEvent.focus(window);
    expect(router.refresh).not.toHaveBeenCalled();
    const venueManagementLink = screen.getByRole("link", { name: "Administrar canchas (otra pestaña)" });
    expect(venueManagementLink).toHaveAttribute("href", "/admin/venues?org=org-1");
    await user.click(venueManagementLink);
    expect(router.refresh).not.toHaveBeenCalled();
    fireEvent.focus(window);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    fireEvent.focus(window);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    await user.click(screen.getByText("Armá equipos con nivel y posiciones"));
    rerender(<NewMatchForm {...props} requestId="refreshed-request" defaultScheduledDate="2026-11-01"
      venues={[...props.venues, { id: "venue-2", name: "Cancha del parque" }]}
      players={players.map((player) => player.id === "player-3" ? { ...player, preferred_position: "MID", secondary_position: "FWD" } : player)} />);
    expect(screen.getByRole("option", { name: "Cancha del parque" })).toBeInTheDocument();
    expect(screen.getByText("Preferida: Mediocampista")).toBeInTheDocument();
    expect(screen.getByText("Secundaria: Delantero")).toBeInTheDocument();
    expect(screen.getByText("Preferida · Mediocampista: 1")).toBeInTheDocument();
    expect([...new FormData(container.querySelector("form")!).entries()]).toEqual(draftEntries);

    await user.click(screen.getByRole("link", { name: "Editar posiciones en Jugadores (otra pestaña)" }));
    fireEvent.focus(window);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("link", { name: "Editar posiciones en Jugadores (otra pestaña)" }));
    unmount();
    fireEvent.focus(window);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it.each(["9v9", "10v10", "11v11"] as const)("muestra preferencias y guía de posiciones antes de convocar en %s", (modality) => {
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" defaultModality={modality}
      players={[{ ...buildPlayers(1)[0], preferred_position: "DEF", secondary_position: "MID" }]} />);
    expect(screen.getByText("Preferida: Defensor")).toBeInTheDocument();
    expect(screen.getByText("Secundaria: Mediocampista")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Armá equipos con nivel y posiciones" })).toHaveTextContent("Si faltan perfiles, completa con los disponibles");
    fireEvent.click(screen.getByText("Armá equipos con nivel y posiciones"));
    expect(screen.getByRole("link", { name: "Editar posiciones en Jugadores (otra pestaña)" })).toHaveAttribute("href", "/admin/players?org=org-1");
    expect(screen.queryByText("Preferencias de los titulares")).not.toBeInTheDocument();
  });

  it.each(["5v5", "6v6", "7v7"] as const)("mantiene la convocatoria de %s sin información de posiciones", (modality) => {
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" defaultModality={modality}
      players={[{ ...buildPlayers(1)[0], preferred_position: "DEF", secondary_position: "MID" }]} />);
    expect(screen.queryByText("Preferida: Defensor")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Armá equipos con nivel y posiciones" })).not.toBeInTheDocument();
  });

  it("resume titulares sin duplicar secundarias, invitados, suplentes o arqueros marcados", async () => {
    const user = userEvent.setup();
    const players = [
      { ...buildPlayers(4)[0], preferred_position: "DEF" as const, secondary_position: "MID" as const },
      { ...buildPlayers(4)[1], preferred_position: "FWD" as const },
      { ...buildPlayers(4)[2], preferred_position: "MID" as const },
      buildPlayers(4)[3]
    ];
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "9v9", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: ["player-2"],
        guests: [{ name: "Invitado titular", rating: 2 }, { name: "Invitado suplente", rating: 3 }],
        substituteAssignments: [{ participantId: "player:player-3", team: null }, { participantId: "guest:2", team: null }] }} />);
    const guide = within(screen.getByRole("region", { name: "Armá equipos con nivel y posiciones" }));
    expect(guide.getByText("Preferida · Defensor: 1")).toBeInTheDocument();
    expect(guide.queryByText(/Preferida · Mediocampista|Preferida · Delantero/)).not.toBeInTheDocument();
    expect(guide.getByText("Arqueros marcados: 1")).toBeInTheDocument();
    expect(guide.getByText("Sin posición guardada: 2")).toBeInTheDocument();
    expect(guide.getByText("Se muestran las preferidas de los titulares. Para armar los equipos también se consideran las secundarias.")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Jugador 3" }), "starter");
    expect(guide.getByText("Preferida · Mediocampista: 1")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 2" }));
    expect(guide.getByText("Preferida · Delantero: 1")).toBeInTheDocument();
    expect(guide.queryByText("Arqueros marcados: 1")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Modalidad"), "7v7");
    expect(screen.queryByText("Preferencias de los titulares")).not.toBeInTheDocument();
  });

  it("mantiene el identificador de creación al editar y reintentar un fallo", async () => {
    vi.mocked(createMatchFormAction).mockResolvedValueOnce({ error: "Intentá nuevamente." }).mockResolvedValueOnce({ error: null });
    const user = userEvent.setup();
    const players = buildPlayers(10);
    const requestId = "11111111-1111-4111-8111-111111111111";
    const { container } = render(<NewMatchForm requestId={requestId} defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players} initialValues={{ modality: "5v5", scheduledTime: "21:00", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);
    const button = screen.getByRole("button", { name: "Crear partido y generar equipos" });
    await user.click(button);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Intentá nuevamente."));
    expect(container.querySelector('input[name="requestId"]')).toHaveValue(requestId);
    await user.click(button);
    await waitFor(() => expect(vi.mocked(createMatchFormAction)).toHaveBeenCalledTimes(2));
    expect(vi.mocked(createMatchFormAction).mock.calls[0][0].get("requestId")).toBe(requestId);
    expect(vi.mocked(createMatchFormAction).mock.calls[1][0].get("requestId")).toBe(requestId);
    vi.mocked(createMatchFormAction).mockClear();
  });
  it("deja a los nuevos convocados como titulares y pide elegir suplentes debajo al superar el cupo", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(22);
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "10v10", playerIds: players.slice(0, 20).map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);

    expect(screen.queryByRole("heading", { name: "Elegí los suplentes" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 21" }));
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 22" }));

    const picker = screen.getByRole("region", { name: "Elegí los suplentes" });
    expect(picker).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rol de Jugador 21" })).toHaveValue("starter");
    expect(screen.getByRole("combobox", { name: "Rol de Jugador 22" })).toHaveValue("starter");
    expect(screen.getByRole("button", { name: "Crear partido y generar equipos" })).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Jugador 21" }), "substitute");
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Jugador 22" }), "A");

    expect(screen.getByRole("button", { name: "Crear partido y generar equipos" })).toBeEnabled();
    expect(JSON.parse(String(new FormData(container.querySelector("form")!).get("substituteAssignmentsPayload")))).toEqual([
      { participantId: "player:player-21", team: null },
      { participantId: "player:player-22", team: "A" }
    ]);
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 21" }));
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 22" }));
    expect(screen.queryByRole("heading", { name: "Elegí los suplentes" })).not.toBeInTheDocument();
  });

  it("permite suplentes sin equipo, conserva todos los convocados y excluye suplentes del armado manual", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(21);
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "10v10", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: [], guests: [{ name: "Refuerzo", rating: 2 }] }} />);
    const submit = screen.getByRole("button", { name: "Crear partido y generar equipos" });
    expect(submit).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Jugador 21" }), "substitute");
    await user.selectOptions(screen.getByRole("combobox", { name: "Rol de Refuerzo" }), "B");
    expect(submit).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("20 de 20 titulares. Más 2 suplentes");
    expect(screen.getByRole("checkbox", { name: "Arquero Jugador 21" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));
    expect(screen.getByRole("button", { name: "Crear partido con equipos manuales" })).toBeEnabled();
    const data = new FormData(container.querySelector("form")!);
    expect(data.getAll("playerIds")).toHaveLength(21);
    expect(JSON.parse(String(data.get("manualAssignmentsPayload")))).toHaveLength(20);
    expect(JSON.parse(String(data.get("substituteAssignmentsPayload")))).toEqual([
      { participantId: "player:player-21", team: null },
      { participantId: "guest:1", team: "B" }
    ]);
    expect(screen.queryByRole("button", { name: "Intercambiar a Jugador 21" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Intercambiar a Refuerzo" })).not.toBeInTheDocument();
  });

  it("precarga suplentes al repetir, limpia sus roles al desconvocar y no los ofrece en F7", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(19);
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "9v9", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: ["player-1", "player-2"], guests: [],
        substituteAssignments: [{ participantId: "player:player-19", team: "A" }] }} />);
    expect(screen.getByRole("combobox", { name: "Rol de Jugador 19" })).toHaveValue("A");
    expect(screen.getByRole("combobox", { name: "Rol de Jugador 1" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 19" }));
    expect(JSON.parse(String(new FormData(container.querySelector("form")!).get("substituteAssignmentsPayload")))).toEqual([]);
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 19" }));
    expect(screen.getByRole("combobox", { name: "Rol de Jugador 19" })).toHaveValue("starter");
    await user.selectOptions(screen.getByLabelText("Modalidad"), "7v7");
    expect(screen.queryByRole("combobox", { name: "Rol de Jugador 19" })).not.toBeInTheDocument();
  });

  it("no crea el partido al presionar Enter en el buscador con la convocatoria completa", async () => {
    const user = userEvent.setup();
    const createAction = vi.mocked(createMatchFormAction);
    createAction.mockClear();
    const players = buildPlayers(10);
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", scheduledTime: "21:00", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);
    const submit = screen.getByRole("button", { name: "Crear partido y generar equipos" });
    expect(submit).toBeEnabled();

    const search = screen.getByRole("searchbox", { name: "Buscar jugador" });
    await user.type(search, "Jugador 1{Enter}");
    expect(createAction).not.toHaveBeenCalled();
    expect(search).toHaveFocus();
    expect(search).toHaveValue("Jugador 1");

    await user.click(submit);
    await waitFor(() => expect(createAction).toHaveBeenCalledOnce());
    expect(createAction.mock.calls[0][0].getAll("playerIds")).toEqual(players.map((player) => player.id));
  });

  it("busca sin acentos y conserva convocados y arqueros ocultos en el envío", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(10);
    players[0].full_name = "Álvaro Pérez";
    const { container } = render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: ["player-1", "player-2"], guests: [] }} />);
    await user.type(screen.getByLabelText("Buscar jugador"), "alvaro");
    expect(screen.getByRole("checkbox", { name: "Juega Álvaro Pérez" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Juega Jugador 2" })).not.toBeInTheDocument();
    const data = new FormData(container.querySelector("form")!);
    expect(data.getAll("playerIds")).toEqual(players.map((player) => player.id));
    expect(data.getAll("goalkeeperPlayerIds")).toEqual(["player-1", "player-2"]);
    await user.clear(screen.getByLabelText("Buscar jugador"));
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 3" }));
    await user.click(screen.getByRole("button", { name: "Convocados (9)" }));
    expect(screen.queryByRole("checkbox", { name: "Juega Jugador 3" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Convocados (9)" })).toHaveAttribute("aria-pressed", "true");
  });
  it("ofrece F10 y exige exactamente 20 convocados", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(21);
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "10v10", playerIds: players.slice(0, 19).map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);
    expect(screen.getByRole("option", { name: "10 vs 10 (20 jugadores)" })).toBeInTheDocument();
    expect(screen.getByLabelText("Modalidad")).toHaveValue("10v10");
    const submit = screen.getByRole("button", { name: "Crear partido y generar equipos" });
    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Falta 1 convocado");
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 20" }));
    expect(submit).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Convocatoria completa: 20 de 20");
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 21" }));
    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Sobra 1 convocado");
  });
  it("habilita la generación automática sólo con la cantidad exacta y cero o dos arqueros", async () => {
    const user = userEvent.setup();
    const players = buildPlayers(11);
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", playerIds: players.slice(0, 9).map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);
    const submit = screen.getByRole("button", { name: "Crear partido y generar equipos" });

    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Falta 1 convocado");
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 10" }));
    expect(submit).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Convocatoria completa: 10 de 10");

    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 1" }));
    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Elegiste un arquero");
    await user.click(screen.getByRole("checkbox", { name: "Arquero Jugador 2" }));
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 11" }));
    expect(submit).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Sobra 1 convocado");
  });

  it("conserva el invitado incompleto, enfoca el nivel y permite corregirlo antes de crear", async () => {
    const user = userEvent.setup();
    const createAction = vi.mocked(createMatchFormAction);
    createAction.mockClear();
    const players = buildPlayers(10);
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={players}
      initialValues={{ modality: "5v5", scheduledTime: "21:00", playerIds: players.map((player) => player.id), goalkeeperPlayerIds: [], guests: [] }} />);

    await user.click(screen.getByRole("button", { name: "Agregar invitado" }));
    await user.type(screen.getByRole("textbox", { name: "Nombre del invitado 1" }), "Refuerzo");
    await user.click(screen.getByRole("button", { name: "Crear partido y generar equipos" }));

    expect(createAction).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Completá el nombre y el nivel del invitado 1");
    expect(screen.getByRole("combobox", { name: "Nivel de Refuerzo" })).toHaveFocus();
    expect(screen.getByRole("combobox", { name: "Nivel de Refuerzo" })).toHaveAttribute("aria-invalid", "true");

    await user.selectOptions(screen.getByRole("combobox", { name: "Nivel de Refuerzo" }), "2");
    await user.click(screen.getByRole("checkbox", { name: "Juega Jugador 10" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Crear partido y generar equipos" }));
    await waitFor(() => expect(createAction).toHaveBeenCalledOnce());
    const formData = createAction.mock.calls[0][0];
    expect(formData.getAll("creationMode")).toEqual(["auto"]);
    expect(formData.getAll("guestNames")).toEqual(["Refuerzo"]);
    expect(formData.getAll("guestRatings")).toEqual(["2"]);
    expect(formData.getAll("playerIds")).toHaveLength(9);
  });

  it("distingue convocar de marcar arquero con etiquetas propias", async () => {
    const user = userEvent.setup();
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />);
    const plays = screen.getByRole("checkbox", { name: "Juega Jugador 1" });
    await user.click(screen.getByText("Jugador 1"));
    expect(plays).toBeChecked();
    const goalkeeper = screen.getByRole("checkbox", { name: "Arquero Jugador 1" });
    await user.click(goalkeeper);
    expect(plays).toBeChecked();
    expect(goalkeeper).toBeChecked();
    await user.click(goalkeeper);
    expect(plays).toBeChecked();
    expect(goalkeeper).not.toBeChecked();
    await user.click(plays);
    await user.click(goalkeeper);
    expect(plays).toBeChecked();
    expect(goalkeeper).toBeChecked();
  });
  it("precarga el partido anterior y permite revisar la nueva fecha", () => {
    const players = buildPlayers(10);
    const { container } = render(<NewMatchForm defaultScheduledDate="2026-09-20" organizationId="org-1" players={players}
      venues={[{ id: "venue-1", name: "Cancha del barrio" }]}
      initialValues={{ modality: "5v5", venueId: "venue-1", scheduledTime: "21:30", playerIds: players.map((p) => p.id), goalkeeperPlayerIds: ["player-1", "player-10"], guests: [] }} />);
    expect(screen.getByLabelText("Modalidad")).toHaveValue("5v5");
    expect(screen.getByLabelText("Cancha")).toHaveValue("venue-1");
    expect(screen.getByLabelText("Hora")).toHaveValue("21:30");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-09-20");
    expect(getCheckbox(container, "playerIds", "player-10")).toBeChecked();
    expect(getCheckbox(container, "goalkeeperPlayerIds", "player-1")).toBeChecked();
  });
  it("respeta la modalidad elegida durante el alta", () => {
    render(<NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} defaultModality="7v7" organizationId="org-1" players={buildPlayers(14)} />);
    expect(screen.getByLabelText("Modalidad")).toHaveValue("7v7");
  });

  it("muestra nombres de equipos solo cuando se arma el partido manual", async () => {
    const user = userEvent.setup();
    render(
      <NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />
    );

    expect(screen.queryByLabelText("Nombre del primer equipo")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Nombre del segundo equipo")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Armar a mano" }));

    expect(screen.getByLabelText("Nombre del primer equipo")).toHaveAttribute("name", "teamALabel");
    expect(screen.getByLabelText("Nombre del segundo equipo")).toHaveAttribute("name", "teamBLabel");
    expect(screen.getByPlaceholderText("Negro")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Blanco")).toBeInTheDocument();
  });

  it("muestra nivel cargado y solo destaca rendimiento alto o bajo al seleccionar convocados", () => {
    render(
      <NewMatchForm
        defaultScheduledDate={DEFAULT_SCHEDULED_DATE}
        organizationId="org-1"
        players={[
          {
            id: "player-high",
            full_name: "Jugador Alto",
            current_rating: 1050,
            initial_rank: 1,
            skill_level: 2,
            display_order: 1
          },
          {
            id: "player-even",
            full_name: "Jugador Parejo",
            current_rating: 1000,
            initial_rank: 2,
            skill_level: 4,
            display_order: 2
          },
          {
            id: "player-low",
            full_name: "Jugador Bajo",
            current_rating: 950,
            initial_rank: 3,
            skill_level: 6,
            display_order: 3
          }
        ]}
      />
    );

    expect(screen.getByText("Nivel 2 - Figura")).toBeInTheDocument();
    expect(screen.getByText("Nivel 4 - Bueno")).toBeInTheDocument();
    expect(screen.getByText("Nivel 6 - Recreativo")).toBeInTheDocument();
    expect(screen.getByText("+ Viene bien")).toBeInTheDocument();
    expect(screen.queryByText("Parejo")).not.toBeInTheDocument();
    expect(screen.getByText("- Viene mal")).toBeInTheDocument();
    expect(screen.queryByText("1050")).not.toBeInTheDocument();
    expect(screen.queryByText("1000")).not.toBeInTheDocument();
    expect(screen.queryByText("950")).not.toBeInTheDocument();
  });

  it("al alternar conserva nombres y asignaciones, y Enter crea sólo el partido manual elegido", async () => {
    const user = userEvent.setup();
    const create = vi.mocked(createMatchFormAction).mockClear();
    const { container } = render(
      <NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />
    );

    await user.selectOptions(screen.getByLabelText("Modalidad"), "5v5");
    fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "21:30" } });

    for (let index = 1; index <= 10; index += 1) {
      await user.click(getCheckbox(container, "playerIds", `player-${index}`));
    }

    await user.click(getCheckbox(container, "goalkeeperPlayerIds", "player-1"));
    await user.click(getCheckbox(container, "goalkeeperPlayerIds", "player-6"));
    screen.getByRole("button", { name: "Armar a mano" }).focus();
    await user.keyboard("{Enter}");

    const manualButton = screen.getByRole("button", {
      name: "Crear partido con equipos manuales"
    });
    expect(screen.queryByRole("button", { name: "Crear partido y generar equipos" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Armado manual de equipos" })).toHaveFocus();
    expect(manualButton).toBeEnabled();
    await user.tab();
    expect(screen.getByRole("button", { name: "Editar convocatoria" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Intercambiar a Jugador 1" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(manualButton).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Intercambiar a Jugador 6" }));
    expect(manualButton).toBeEnabled();
    await user.type(screen.getByLabelText("Nombre del primer equipo"), "Rojos");
    await user.type(screen.getByLabelText("Nombre del segundo equipo"), "Azules");
    await user.click(screen.getByRole("button", { name: "Volver a automático" }));
    expect(screen.getByRole("button", { name: "Crear partido y generar equipos" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Crear partido con equipos manuales" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));
    await user.click(screen.getByLabelText("Nombre del segundo equipo"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    const data = create.mock.calls[0][0];
    expect(data.getAll("creationMode")).toEqual(["manual"]);
    expect(data.get("teamALabel")).toBe("Rojos");
    expect(data.get("teamBLabel")).toBe("Azules");
    const payload = JSON.parse(String(data.get("manualAssignmentsPayload")));
    expect(payload).toHaveLength(10);
    expect(payload).toContainEqual({ participantId: "player:player-1", team: "B" });
    expect(payload).toContainEqual({ participantId: "player:player-6", team: "A" });
  });

  it("bloquea el submit manual si faltan jugadores", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />
    );

    await user.selectOptions(screen.getByLabelText("Modalidad"), "5v5");

    for (let index = 1; index <= 9; index += 1) {
      await user.click(getCheckbox(container, "playerIds", `player-${index}`));
    }

    await user.click(screen.getByRole("button", { name: "Armar a mano" }));

    expect(
      screen.getByText("Necesitás 10 titulares para confirmar los equipos.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Crear partido con equipos manuales" })
    ).toBeDisabled();
  });

  it("aclara la escala especial para invitados temporales", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />
    );

    await user.click(screen.getByRole("button", { name: "Agregar invitado" }));

    expect(screen.getByText(/Invitado superior: mejor que Estrella/)).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Invitado superior - mejor que Estrella" })
    ).toHaveValue("0.5");

    await user.type(screen.getByPlaceholderText("Nombre invitado #1"), "Crack");
    await user.selectOptions(screen.getByLabelText("Nivel de Crack"), "0.5");

    const ratingSelect = container.querySelector('select[name="guestRatings"]') as HTMLSelectElement;
    expect(ratingSelect.value).toBe("0.5");
  });

  it("impide intercambiar un arquero por un jugador de campo y permite cancelar sin mover a nadie", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <NewMatchForm defaultScheduledDate={DEFAULT_SCHEDULED_DATE} organizationId="org-1" players={buildPlayers(10)} />
    );

    await user.selectOptions(screen.getByLabelText("Modalidad"), "5v5");

    for (let index = 1; index <= 10; index += 1) {
      await user.click(getCheckbox(container, "playerIds", `player-${index}`));
    }

    await user.click(getCheckbox(container, "goalkeeperPlayerIds", "player-1"));
    await user.click(getCheckbox(container, "goalkeeperPlayerIds", "player-2"));
    await user.click(screen.getByRole("button", { name: "Armar a mano" }));

    const payload = () => new FormData(container.querySelector("form")!).get("manualAssignmentsPayload");
    const before = payload();
    const goalkeeper = screen.getByRole("button", { name: "Intercambiar a Jugador 1" });
    await user.click(goalkeeper);
    expect(goalkeeper).toHaveAttribute("aria-pressed", "true");
    const opposite = within(screen.getByRole("group", { name: "Equipo Blanco" }));
    expect(opposite.getByRole("button", { name: "Intercambiar a Jugador 2" })).toBeEnabled();
    const fieldPlayers = opposite.getAllByRole("button").filter(button => button.textContent?.includes("Arquero") === false);
    expect(fieldPlayers).toHaveLength(4);
    fieldPlayers.forEach(button => expect(button).toBeDisabled());
    expect(screen.getByRole("button", { name: "Crear partido con equipos manuales" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancelar cambio" }));
    expect(goalkeeper).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Crear partido con equipos manuales" })).toBeEnabled();
    expect(payload()).toEqual(before);
  });
});
