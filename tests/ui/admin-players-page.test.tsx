import { act, fireEvent, render as renderUi, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPlayersPage from "@/app/admin/(panel)/players/page";
import { organizationQueryKeys } from "@/lib/query/keys";

const mocks = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), upload: vi.fn(), injury: vi.fn(), archive: vi.fn(), remove: vi.fn(),
  players: vi.fn(), canArchive: vi.fn()
}));
vi.mock("@/app/admin/(panel)/players/actions", () => ({ deletePlayerAction: mocks.remove, bulkCreatePlayersAction: vi.fn() }));
vi.mock("@/app/admin/(panel)/form-actions", () => ({
  createPlayerFormAction: mocks.create, updatePlayersFormAction: mocks.update, uploadPlayerPhotoFormAction: mocks.upload,
  setPlayerInjuryFormAction: mocks.injury, setPlayerArchivedFormAction: mocks.archive
}));
vi.mock("@/components/admin/admin-current-group-card", () => ({ AdminCurrentGroupCard: () => <p>Grupo actual: Los viernes</p> }));
vi.mock("@/lib/auth/admin", () => ({ requireAdminOrganization: async () => ({ admin: {}, selectedOrganization: { id: "org-1", slug: "viernes", name: "Los viernes" } }), getOrganizationWriteAccess: async () => ({ canWrite: true }) }));
vi.mock("@/lib/queries/admin", () => ({ getAdminPlayers: mocks.players, canArchiveGroupPlayers: mocks.canArchive }));
const players = [
  { id: "player-1", active: true, full_name: "Ana Pérez", skill_level: 3, photo_path: null, is_injured: false, preferred_position: "DEF", secondary_position: "MID", updated_at: "2026-01-01T01:02:03.123456+00:00" },
  { id: "player-2", active: true, full_name: "Luz Díaz", skill_level: 4, photo_path: null, is_injured: true, updated_at: "2026-01-01T01:02:03.123457+00:00" }
];
let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  window.sessionStorage.clear();
  mocks.players.mockReset().mockResolvedValue(players);
  mocks.canArchive.mockReset().mockResolvedValue(false);
  mocks.archive.mockReset().mockResolvedValue({ error: null });
  mocks.remove.mockReset();
  mocks.create.mockReset().mockResolvedValue({ error: null });
  mocks.update.mockReset().mockResolvedValue({ error: null }); mocks.upload.mockReset(); mocks.injury.mockReset().mockResolvedValue({ error: null });
});

function render(element: ReactNode) {
  return renderUi(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

function actionsPanel(playerName: string) {
  const button = screen.getByRole("button", { name: `Acciones de ${playerName}` });
  const panel = document.getElementById(button.getAttribute("aria-controls")!);
  if (!panel) throw new Error(`No se encontró el panel de acciones de ${playerName}.`);
  return panel;
}

describe("planilla de jugadores", () => {
  it("sin permiso ignora la URL de archivados y conserva la planilla completa sin acciones de archivo", async () => {
    mocks.players.mockResolvedValue([players[0], { ...players[1], active: false }]);
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "archive" }) }));
    expect(screen.getByRole("link", { name: "Editar planilla" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: /Archivados|Plantel actual/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Volver al plantel")).not.toBeInTheDocument();
    expect(screen.queryByText("Archivar")).not.toBeInTheDocument();
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    expect(new FormData(form).getAll("playerId")).toEqual(["player-1", "player-2"]);
  });

  it("edita sólo el plantel actual pero reconoce los nombres archivados al pegar una lista", async () => {
    const user = userEvent.setup();
    mocks.canArchive.mockResolvedValue(true);
    mocks.players.mockResolvedValue([{ ...players[0], active: false }, players[1]]);
    const view = render(await AdminPlayersPage({ searchParams: Promise.resolve({}) }));
    expect(mocks.canArchive).toHaveBeenCalledWith("org-1");
    expect(screen.getByRole("link", { name: "Plantel actual" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Archivados (1)" })).toHaveAttribute("href", "/admin/players?view=archive&org=viernes");
    expect(screen.queryByRole("textbox", { name: "Nombre de Ana Pérez" })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Nombre de Luz Díaz" }), " R.");
    await user.click(screen.getByRole("button", { name: "Guardar toda la planilla" }));
    const data = mocks.update.mock.calls[0][0] as FormData;
    expect(data.getAll("playerId")).toEqual(["player-2"]);
    expect(data.getAll("expectedUpdatedAt")).toEqual(["2026-01-01T01:02:03.123457+00:00"]);
    expect(data.getAll("fullName")).toEqual(["Luz Díaz R."]);
    view.unmount();

    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new" }) }));
    await user.click(screen.getByRole("textbox", { name: "Nombres de jugadores, uno por línea" }));
    await user.paste("ANA PÉREZ");
    expect(screen.getByRole("status", { name: "Vista previa de la lista" })).toHaveTextContent("ya están en el grupo");
    expect(screen.getByRole("button", { name: "Cargar lista de jugadores" })).toBeDisabled();
    expect(screen.getByText(/recuperá.*Archivados/i)).toBeVisible();
  });

  it("conserva la modalidad entre pantallas y detalla los activos al pegar una lista con archivados", async () => {
    mocks.canArchive.mockResolvedValue(true);
    mocks.players.mockResolvedValue([{ ...players[0], active: false }, players[1]]);
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new", modality: "5v5" }) }));
    expect(screen.getByRole("link", { name: "Plantel actual" })).toHaveAttribute("href", "/admin/players?view=edit&modality=5v5&org=viernes");
    expect(screen.getByRole("link", { name: "Archivados (1)" })).toHaveAttribute("href", "/admin/players?view=archive&modality=5v5&org=viernes");
    await user.click(screen.getByRole("textbox", { name: "Nombres de jugadores, uno por línea" }));
    await user.paste("Ana Pérez\nLuz Díaz\nNico Paz\nnico paz");
    expect(screen.getByRole("status", { name: "Vista previa de la lista" })).toHaveTextContent(/1 jugador nuevo.*2 activos/);
    expect(screen.getByText(/Ana Pérez.*Primero guardá.*Después.*Archivados/i)).toBeVisible();
  });

  it("al volver al plantel permite completar el partido con invitados sin cambiar de modalidad", async () => {
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit", modality: "5v5" }) }));
    expect(screen.getByRole("link", { name: "Armar partido de 5 vs 5" })).toHaveAttribute("href", "/admin/matches/new?modality=5v5&org=viernes");
    expect(screen.getByText("Podés completar con invitados.")).toBeVisible();
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    expect(new FormData(form).get("modality")).toBe("5v5");
  });

  it("protege las ediciones, distingue eliminar de archivar y conserva la versión de la ficha al confirmar", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.canArchive.mockResolvedValue(true);
    mocks.archive.mockResolvedValueOnce({ error: "La ficha cambió. Recargá el plantel." });
    render(await AdminPlayersPage({ searchParams: Promise.resolve({}) }));
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    const archive = screen.getByRole("button", { name: "Archivar" });
    const name = screen.getByRole("textbox", { name: "Nombre de Luz Díaz" });
    await user.type(name, " R.");
    await user.click(archive);
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.archive).not.toHaveBeenCalled();
    expect(screen.getByText(/Guardá o descartá la planilla/)).toHaveFocus();
    expect(name).toHaveValue("Luz Díaz R.");
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(within(actionsPanel("Ana Pérez")).getByText("Sin historial, el borrado es permanente.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/Ana Pérez.*permanente/i));
    expect(mocks.remove).not.toHaveBeenCalled();
    await user.click(archive);
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/Ana Pérez.*ficha.*partidos.*estadísticas/i));
    expect(mocks.archive).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await user.click(archive);
    expect(await screen.findByRole("alert")).toHaveTextContent("La ficha cambió. Recargá el plantel.");
    expect(archive).toBeEnabled();
    expect(Object.fromEntries(mocks.archive.mock.calls[0][0] as FormData)).toEqual({
      organizationId: "org-1", playerId: "player-1", archived: "true", expectedUpdatedAt: "2026-01-01T01:02:03.123456+00:00"
    });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("permite volver al plantel con la misma ficha cuando todos están archivados y refresca el ranking", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.canArchive.mockResolvedValue(true);
    mocks.players.mockResolvedValue([{ ...players[0], active: false, updated_at: "2026-03-02T00:00:00.654321+00:00" }]);
    const view = render(await AdminPlayersPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(/El plantel actual está vacío/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Guardar toda la planilla" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Archivados (1)" })).toHaveAttribute("href", "/admin/players?view=archive&org=viernes");
    view.unmount();

    const key = organizationQueryKeys.standings("org-1");
    queryClient.setQueryDefaults(key, { queryFn: async () => [{ playerId: "player-1" }] });
    queryClient.setQueryData(key, []);
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "archive" }) }));
    expect(screen.getByRole("link", { name: "Archivados (1)" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Plantel actual" })).toHaveAttribute("href", "/admin/players?view=edit&org=viernes");
    expect(screen.queryByRole("button", { name: "Eliminar" })).not.toBeInTheDocument();
    const restore = within(screen.getByRole("listitem")).getByRole("button", { name: "Volver al plantel" });
    await user.click(restore);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Ana Pérez"));
    expect(mocks.archive).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await user.click(restore);
    await waitFor(() => expect(queryClient.getQueryData(key)).toEqual([{ playerId: "player-1" }]));
    expect(Object.fromEntries(mocks.archive.mock.calls[0][0] as FormData)).toEqual({
      organizationId: "org-1", playerId: "player-1", archived: "false", expectedUpdatedAt: "2026-03-02T00:00:00.654321+00:00"
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("muestra el archivo vacío incluso si todavía no hay jugadores", async () => {
    mocks.players.mockResolvedValue([]);
    mocks.canArchive.mockResolvedValue(true);
    const firstVisit = render(await AdminPlayersPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Cargá tus primeros jugadores" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Archivados (0)" })).toHaveAttribute("href", "/admin/players?view=archive&org=viernes");
    firstVisit.unmount();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "archive" }) }));
    expect(screen.getByRole("link", { name: "Archivados (0)" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText(/No hay jugadores archivados/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Guardar toda la planilla" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Crear jugador" })).not.toBeInTheDocument();
  });
  it("abre la planilla por defecto con navegación al alta y niveles editables del 1 al 7", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("heading", { name: "Gestión de jugadores" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Editar planilla de jugadores" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Alta de jugador" })).toHaveAttribute("href", "/admin/players?view=new&org=viernes");
    expect(screen.getByRole("link", { name: "Editar planilla" })).toHaveAttribute("href", "/admin/players?view=edit&org=viernes");
    expect(screen.queryByRole("button", { name: "Crear jugador" })).not.toBeInTheDocument();
    expect(screen.queryByText("Rendimiento")).not.toBeInTheDocument();

    const level = screen.getByRole("combobox", { name: "Nivel de habilidad de Ana Pérez" });
    expect(within(level).getAllByRole("option").map((option) => (option as HTMLOptionElement).value))
      .toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    await user.click(screen.getByText("Ayuda sobre niveles, posiciones y lesiones"));
    expect(screen.getByText(/La planilla se ordena de Nivel 1 a Nivel 7/)).toBeVisible();
  });

  it("abre el alta explícita sin la planilla y conserva el acceso al grupo", async () => {
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new" }) }));

    expect(screen.getByRole("textbox", { name: "Nombre completo del jugador" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Crear jugador" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Guardar toda la planilla" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Editar planilla" })).toHaveAttribute("href", "/admin/players?view=edit&org=viernes");
    expect(screen.getByRole("combobox", { name: "Nivel de habilidad" })).toHaveValue("5");
  });

  it("anticipa altas, repetidos y jugadores existentes sin modificar la lista pegada", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new" }) }));
    const list = screen.getByRole("textbox", { name: "Nombres de jugadores, uno por línea" });
    const submit = screen.getByRole("button", { name: "Cargar lista de jugadores" });
    await user.click(list);
    const names = "1. Nico López\n2) ANA PÉREZ\n\nnico lópez\n4- Sofía Ruiz";
    await user.paste(names);
    const preview = screen.getByRole("status", { name: "Vista previa de la lista" });
    expect(preview).toHaveTextContent("2 jugadores nuevos");
    expect(preview).toHaveTextContent("1 repetido");
    expect(preview).toHaveTextContent("1 ya registrado");
    expect(list).toHaveValue(names);
    expect(submit).toBeEnabled();
    await user.type(list, "{enter}X");
    expect(list).toHaveAccessibleDescription(/línea 6/i);
    expect(submit).toBeDisabled();
    await user.type(list, "avi");
    expect(preview).toHaveTextContent("3 jugadores nuevos");
    expect(submit).toBeEnabled();
    await user.clear(list);
    await user.paste("ANA PÉREZ");
    expect(preview).toHaveTextContent("ya están en el grupo");
    expect(submit).toBeDisabled();
    await user.type(list, "{enter}Dani");
    expect(preview).toHaveTextContent("1 jugador nuevo");
    expect(submit).toBeEnabled();
  });

  it("permite ajustar los niveles sin perder la modalidad elegida después del alta", async () => {
    render(await AdminPlayersPage({ searchParams: Promise.resolve({
      from: "list", view: "edit", success: "2 jugadores cargados.", modality: "5v5"
    }) }));
    expect(screen.getByRole("link", { name: "Armar partido" })).toHaveAttribute("href", "/admin/matches/new?modality=5v5&org=viernes");
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    const data = new FormData(form);
    expect(data.get("modality")).toBe("5v5");
    expect(data.get("from")).toBe("list");
  });

  it("refresca rankings recientes del grupo, incluida otra temporada, antes de terminar el guardado", async () => {
    const user = userEvent.setup();
    const currentKey = organizationQueryKeys.standings("org-1");
    const historicalKey = organizationQueryKeys.standings("org-1", "all");
    const otherGroupKey = organizationQueryKeys.standings("org-2");
    const previous = [{ playerId: "player-1", isInjured: false }];
    const updated = [{ playerId: "player-1", isInjured: true }];
    let finishRefetch!: (data: typeof updated) => void;
    const fetchCurrent = vi.fn(() => new Promise<typeof updated>((resolve) => { finishRefetch = resolve; }));
    const fetchHistorical = vi.fn().mockResolvedValue(updated);
    const fetchOtherGroup = vi.fn().mockResolvedValue(previous);
    queryClient.setQueryDefaults(currentKey, { queryFn: fetchCurrent });
    queryClient.setQueryDefaults(historicalKey, { queryFn: fetchHistorical });
    queryClient.setQueryDefaults(otherGroupKey, { queryFn: fetchOtherGroup });
    for (const key of [currentKey, historicalKey, otherGroupKey]) queryClient.setQueryData(key, previous);
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    const button = screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" });
    await user.click(button);
    await waitFor(() => expect(fetchCurrent).toHaveBeenCalledOnce());
    expect(fetchHistorical).toHaveBeenCalledOnce();
    expect(fetchOtherGroup).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    await act(async () => { finishRefetch(updated); });
    await waitFor(() => expect(button).toBeEnabled());
    expect(queryClient.getQueryData(currentKey)).toEqual(updated);
    expect(queryClient.getQueryData(historicalKey)).toEqual(updated);
    expect(queryClient.getQueryData(otherGroupKey)).toEqual(previous);
  });

  it("mantiene la lesión visible y agrupa sus cambios con las acciones desplegables", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const anaActions = screen.getByRole("button", { name: "Acciones de Ana Pérez" });
    const luzActions = screen.getByRole("button", { name: "Acciones de Luz Díaz" });
    expect(anaActions).toHaveAttribute("aria-expanded", "false");
    expect(luzActions).toHaveAttribute("aria-expanded", "false");
    expect(actionsPanel("Ana Pérez")).not.toBeVisible();
    expect(actionsPanel("Luz Díaz")).not.toBeVisible();
    expect(screen.queryByRole("button", { name: "Marcar lesionado a Ana Pérez" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Marcar recuperado a Luz Díaz" })).not.toBeInTheDocument();
    const badge = screen.getByText("Lesionado");
    expect(badge).toBeVisible();
    expect(actionsPanel("Luz Díaz")).not.toContainElement(badge);
    await user.click(anaActions);
    expect(anaActions).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Acciones de Ana Pérez" })).toBeVisible();
    const injuryButton = screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" });
    expect(injuryButton).toBeVisible();
    expect(injuryButton).toHaveAccessibleDescription(/no se cuentan como inactivos/);
    await user.click(injuryButton);
    await waitFor(() => expect(mocks.injury).toHaveBeenCalledOnce());
    const marked = mocks.injury.mock.calls[0][0] as FormData;
    expect(Array.from(marked.entries())).toEqual([["organizationId", "org-1"], ["playerId", "player-1"], ["isInjured", "true"]]);
    await user.click(anaActions);
    expect(anaActions).toHaveAttribute("aria-expanded", "false");
    expect(injuryButton).not.toBeVisible();
    await user.click(luzActions);
    const recoverButton = screen.getByRole("button", { name: "Marcar recuperado a Luz Díaz" });
    expect(recoverButton).toBeVisible();
    await user.click(recoverButton);
    await waitFor(() => expect(mocks.injury).toHaveBeenCalledTimes(2));
    const recovered = mocks.injury.mock.calls[1][0] as FormData;
    expect(recovered.get("playerId")).toBe("player-2");
    expect(recovered.get("isInjured")).toBe("false");
    await user.click(luzActions);
    expect(recoverButton).not.toBeVisible();
    expect(badge).toBeVisible();
  });

  it("protege la planilla sin guardar al intentar cambiar una lesión", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const name = screen.getByRole("textbox", { name: "Nombre de Ana Pérez" });
    await user.clear(name);
    await user.type(name, "Ana nueva");
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    await user.click(screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" }));
    expect(mocks.injury).not.toHaveBeenCalled();
    expect(name).toHaveValue("Ana nueva");
    expect(screen.getByText(/Guardá o descartá la planilla antes de cambiar lesiones/)).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    await user.click(screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" }));
    await waitFor(() => expect(mocks.injury).toHaveBeenCalledOnce());
  });

  it("bloquea edición durante una lesión pendiente y permite reintentar si falla", async () => {
    const user = userEvent.setup();
    let finishSave!: (result: { error: string | null }) => void;
    mocks.injury.mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve; }));
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    const injuryButton = screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" });
    const name = screen.getByRole("textbox", { name: "Nombre de Ana Pérez" });
    await user.click(injuryButton);
    await waitFor(() => expect(mocks.injury).toHaveBeenCalledOnce());
    expect(injuryButton).toBeDisabled();
    expect(name).toBeDisabled();
    expect(screen.getByRole("button", { name: "Guardar toda la planilla" })).toBeDisabled();
    expect(within(actionsPanel("Luz Díaz")).getByLabelText("Marcar recuperado a Luz Díaz")).toBeDisabled();
    await act(async () => { finishSave({ error: "No se pudo guardar el estado de lesión." }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo guardar el estado de lesión.");
    expect(injuryButton).toBeEnabled();
    expect(name).toBeEnabled();
    expect(name).toHaveValue("Ana Pérez");
    await user.click(injuryButton);
    await waitFor(() => expect(mocks.injury).toHaveBeenCalledTimes(2));
    expect((mocks.injury.mock.calls[1][0] as FormData).get("isInjured")).toBe("true");
  });

  it("bloquea edición, descarte y fotos durante el guardado sin quitar datos del envío", async () => {
    const user = userEvent.setup();
    let finishSave!: (result: { error: string | null }) => void;
    mocks.update.mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve; }));
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const name = screen.getByRole("textbox", { name: "Nombre de Ana Pérez" });
    const level = screen.getByRole("combobox", { name: "Nivel de habilidad de Ana Pérez" });
    const preferredPosition = screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" });
    const secondaryPosition = screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" });
    await user.clear(name);
    await user.type(name, "Ana nueva");
    await user.selectOptions(level, "6");
    await user.selectOptions(preferredPosition, "GK");
    await user.selectOptions(secondaryPosition, "DEF");
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    await user.click(screen.getByRole("button", { name: "Guardar toda la planilla" }));

    await waitFor(() => expect(mocks.update).toHaveBeenCalledOnce());
    const submitted = mocks.update.mock.calls[0][0] as FormData;
    expect(submitted.getAll("playerId")).toEqual(["player-1", "player-2"]);
    expect(submitted.getAll("expectedUpdatedAt")).toEqual(["2026-01-01T01:02:03.123456+00:00", "2026-01-01T01:02:03.123457+00:00"]);
    expect(submitted.getAll("fullName")).toEqual(["Ana nueva", "Luz Díaz"]);
    expect(submitted.getAll("skillLevel")).toEqual(["6", "4"]);
    expect(submitted.getAll("preferredPosition")).toEqual(["GK", ""]);
    expect(submitted.getAll("secondaryPosition")).toEqual(["DEF", ""]);
    expect(name).toBeDisabled();
    expect(level).toBeDisabled();
    expect(preferredPosition).toBeDisabled();
    expect(secondaryPosition).toBeDisabled();
    expect(screen.getByRole("button", { name: "Descartar cambios" })).toBeDisabled();
    for (const input of screen.getAllByLabelText("Foto del jugador")) expect(input).toBeDisabled();
    for (const button of screen.getAllByText("Eliminar")) expect(button).toBeDisabled();
    await user.type(name, " segunda edición");
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(name).toHaveValue("Ana nueva");
    expect(level).toHaveValue("6");
    expect(preferredPosition).toHaveValue("GK");
    expect(secondaryPosition).toHaveValue("DEF");

    await act(async () => { finishSave({ error: "No se pudo guardar la planilla." }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo guardar la planilla.");
    expect(name).toBeEnabled();
    expect(level).toBeEnabled();
    expect(preferredPosition).toBeEnabled();
    expect(secondaryPosition).toBeEnabled();
    expect(name).toHaveValue("Ana nueva");
    expect(level).toHaveValue("6");
    expect(preferredPosition).toHaveValue("GK");
    expect(secondaryPosition).toHaveValue("DEF");
    expect(screen.getByRole("button", { name: "Descartar cambios" })).toBeEnabled();
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toContain("Ana nueva");
    await user.type(name, " corregida");
    expect(name).toHaveValue("Ana nueva corregida");
  });
  it("protege los cambios frente a fotos y navegación y los recupera al volver", async () => {
    const user = userEvent.setup();
    const view = render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const name = screen.getByRole("textbox", { name: "Nombre de Ana Pérez" });
    await user.type(name, " ");
    expect(screen.getByText("La planilla está guardada.")).toBeVisible();
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toBeNull();
    await user.clear(name);
    await user.type(name, "Ana nueva");
    expect(screen.getByText("1 jugador con cambios sin guardar.")).toBeVisible();
    const panel = actionsPanel("Ana Pérez");
    expect(panel).not.toBeVisible();
    fireEvent.submit(within(panel).getByLabelText("Foto del jugador").closest("form")!);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(screen.getByText(/Guardá o descartá la planilla/)).toBeVisible();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("link", { name: "Alta de jugador" }));
    expect(confirm).toHaveBeenCalledOnce();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    view.unmount();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    expect(screen.getByRole("textbox", { name: "Nombre de Ana Pérez" })).toHaveValue("Ana nueva");
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(screen.getByRole("textbox", { name: "Nombre de Ana Pérez" })).toHaveValue("Ana Pérez");
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toBeNull();
  });
  it("no restaura un borrador encima de una versión nueva guardada en servidor", async () => {
    window.sessionStorage.setItem("fdf:players-draft:v1:org-1", JSON.stringify({ "player-1": { name: "Edición vieja", level: "6", originalName: "Nombre anterior", originalLevel: "3" } }));
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    expect(screen.getByRole("textbox", { name: "Nombre de Ana Pérez" })).toHaveValue("Ana Pérez");
    expect(screen.getByText("La planilla está guardada.")).toBeVisible();
  });
  it("edita nombres y niveles en un solo envío y mantiene fotos y baja como acciones secundarias", async () => {
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const user = userEvent.setup();
    const name = screen.getByRole("textbox", { name: "Nombre de Ana Pérez" });
    expect(name).toBeVisible();
    await user.clear(name); await user.type(name, "Ana Pérez nueva");
    await user.selectOptions(screen.getByRole("combobox", { name: "Nivel de habilidad de Ana Pérez" }), "6");
    for (const input of screen.getAllByLabelText("Foto del jugador")) expect(input).not.toBeVisible();
    for (const button of screen.getAllByText("Eliminar")) expect(button).not.toBeVisible();
    await user.click(screen.getByRole("button", { name: "Guardar toda la planilla" }));
    const data = mocks.update.mock.calls[0][0] as FormData;
    expect(data.getAll("playerId")).toEqual(["player-1", "player-2"]);
    expect(data.getAll("fullName")).toEqual(["Ana Pérez nueva", "Luz Díaz"]);
    expect(data.getAll("skillLevel")).toEqual(["6", "4"]);
    expect(data.has("currentRating")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    const panel = screen.getByRole("region", { name: "Acciones de Ana Pérez" });
    expect(within(panel).getByLabelText("Foto del jugador")).toBeVisible();
    expect(within(panel).getByRole("button", { name: "Subir foto" })).toBeVisible();
  });
  it("abre la fila correcta para recuperar una foto fallida sin ofrecer otro alta", async () => {
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit", photoPlayer: "player-2", notice: "Jugador creado. Revisá la foto." }) }));
    expect(screen.getByText("Jugador creado. Revisá la foto.")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Acciones de Luz Díaz" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Acciones de Ana Pérez" })).toHaveAttribute("aria-expanded", "false");
    const panel = screen.getByRole("region", { name: "Acciones de Luz Díaz" });
    expect(within(panel).getByLabelText("Foto del jugador")).toBeVisible();
    const form = within(panel).getByRole("button", { name: "Subir foto" }).closest("form")!;
    expect(new FormData(form).get("playerId")).toBe("player-2");
    expect(screen.queryByRole("button", { name: "Crear jugador" })).not.toBeInTheDocument();
  });

  it("permite crear con posiciones opcionales y las envía junto con el nivel", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new" }) }));
    await user.type(screen.getByRole("textbox", { name: "Nombre completo del jugador" }), "Ana nueva");
    const preferred = screen.getByRole("combobox", { name: "Posición preferida" });
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria" });
    expect(preferred).toHaveValue("");
    expect(secondary).toHaveValue("");
    expect(preferred).not.toBeRequired();
    expect(secondary).not.toBeRequired();
    expect(secondary).toBeDisabled();
    await user.selectOptions(preferred, "FWD");
    expect(secondary).toBeEnabled();
    expect(within(secondary).getByRole("option", { name: "Delantero" })).toBeDisabled();
    await user.selectOptions(secondary, "MID");
    await user.click(screen.getByRole("button", { name: "Crear jugador" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const submitted = mocks.create.mock.calls[0][0] as FormData;
    expect(submitted.get("fullName")).toBe("Ana nueva");
    expect(submitted.get("skillLevel")).toBe("5");
    expect(submitted.get("preferredPosition")).toBe("FWD");
    expect(submitted.get("secondaryPosition")).toBe("MID");
  });

  it("limpia la secundaria incompatible y envía una entrada por jugador incluso sin preferencia", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const preferred = screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" });
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" });
    const otherSecondary = screen.getByRole("combobox", { name: "Posición secundaria de Luz Díaz" });
    expect(otherSecondary).toBeDisabled();
    await user.selectOptions(preferred, "MID");
    expect(secondary).toHaveValue("");
    expect(within(secondary).getByRole("option", { name: "Mediocampista" })).toBeDisabled();
    await user.selectOptions(secondary, "MID");
    expect(secondary).toHaveValue("");
    await user.selectOptions(secondary, "FWD");
    await user.selectOptions(preferred, "");
    expect(secondary).toHaveValue("");
    expect(secondary).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Posición preferida de Luz Díaz" }), "GK");
    await user.selectOptions(otherSecondary, "DEF");
    await user.click(screen.getByRole("button", { name: "Guardar toda la planilla" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledOnce());
    const submitted = mocks.update.mock.calls[0][0] as FormData;
    expect(submitted.getAll("preferredPosition")).toEqual(["", "GK"]);
    expect(submitted.getAll("secondaryPosition")).toEqual(["", "DEF"]);
  });

  it("sincroniza campos dependientes y FormData al restaurar y descartar un borrador vacío", async () => {
    const user = userEvent.setup();
    const view = render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" }), "");
    view.unmount();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const preferred = screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" });
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" });
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    expect(preferred).toHaveValue("");
    expect(secondary).toHaveValue("");
    expect(secondary).toBeDisabled();
    expect(new FormData(form).getAll("secondaryPosition")).toEqual(["", ""]);
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(preferred).toHaveValue("DEF");
    expect(secondary).toHaveValue("MID");
    expect(secondary).toBeEnabled();
    expect(within(secondary).getByRole("option", { name: "Defensor" })).toBeDisabled();
    expect(new FormData(form).getAll("secondaryPosition")).toEqual(["MID", ""]);
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toBeNull();
  });

  it("restablece dependencias y borrador al resetear la planilla", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" }), "");
    await user.selectOptions(screen.getByRole("combobox", { name: "Posición preferida de Luz Díaz" }), "FWD");
    await user.selectOptions(screen.getByRole("combobox", { name: "Posición secundaria de Luz Díaz" }), "GK");
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    await act(async () => { form.reset(); });
    expect(screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "Posición secundaria de Luz Díaz" })).toBeDisabled();
    expect(new FormData(form).getAll("preferredPosition")).toEqual(["DEF", ""]);
    expect(new FormData(form).getAll("secondaryPosition")).toEqual(["MID", ""]);
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toBeNull();
    expect(screen.getByText("La planilla está guardada.")).toBeVisible();
  });

  it("habilita la secundaria de un borrador sobre un jugador sin posiciones y la deshabilita al descartar", async () => {
    window.sessionStorage.setItem("fdf:players-draft:v1:org-1", JSON.stringify({ "player-2": {
      name: "Luz Díaz", level: "4", preferredPosition: "GK", secondaryPosition: "FWD",
      originalName: "Luz Díaz", originalLevel: "4", originalPreferredPosition: "", originalSecondaryPosition: ""
    } }));
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria de Luz Díaz" });
    const form = screen.getByRole("button", { name: "Guardar toda la planilla" }).closest("form")!;
    expect(secondary).toHaveValue("FWD");
    expect(secondary).toBeEnabled();
    expect(within(secondary).getByRole("option", { name: "Arquero" })).toBeDisabled();
    expect(new FormData(form).getAll("secondaryPosition")).toEqual(["MID", "FWD"]);
    await userEvent.setup().click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(secondary).toHaveValue("");
    expect(secondary).toBeDisabled();
    expect(new FormData(form).getAll("secondaryPosition")).toEqual(["MID", ""]);
  });

  it("restablece la secundaria después de un alta exitosa", async () => {
    const user = userEvent.setup();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "new" }) }));
    await user.type(screen.getByRole("textbox", { name: "Nombre completo del jugador" }), "Ana nueva");
    const preferred = screen.getByRole("combobox", { name: "Posición preferida" });
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria" });
    await user.selectOptions(preferred, "FWD");
    await user.selectOptions(secondary, "MID");
    await user.click(screen.getByRole("button", { name: "Crear jugador" }));
    await waitFor(() => expect(preferred).toHaveValue(""));
    expect(secondary).toHaveValue("");
    expect(secondary).toBeDisabled();
    const form = screen.getByRole("button", { name: "Crear jugador" }).closest("form")!;
    expect(new FormData(form).getAll("secondaryPosition")).toEqual([""]);
  });

  it("considera las posiciones como cambios, protege acciones y navegación, y restaura o descarta el borrador", async () => {
    const user = userEvent.setup();
    const view = render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    const preferred = screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" });
    const secondary = screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" });
    expect(preferred).toHaveValue("DEF");
    expect(secondary).toHaveValue("MID");
    expect(preferred).toHaveAccessibleDescription(/si faltan posiciones/);
    expect(screen.getByRole("combobox", { name: "Posición preferida de Luz Díaz" })).toHaveValue("");
    await user.selectOptions(preferred, "GK");
    await user.selectOptions(secondary, "FWD");
    expect(screen.getByText("1 jugador con cambios sin guardar.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Acciones de Ana Pérez" }));
    await user.click(screen.getByRole("button", { name: "Marcar lesionado a Ana Pérez" }));
    expect(mocks.injury).not.toHaveBeenCalled();
    const panel = screen.getByRole("region", { name: "Acciones de Ana Pérez" });
    fireEvent.submit(within(panel).getByLabelText("Foto del jugador").closest("form")!);
    expect(mocks.upload).not.toHaveBeenCalled();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("link", { name: "Alta de jugador" }));
    expect(confirm).toHaveBeenCalledOnce();
    view.unmount();
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    expect(screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" })).toHaveValue("GK");
    expect(screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" })).toHaveValue("FWD");
    await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" })).toHaveValue("DEF");
    expect(screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" })).toHaveValue("MID");
    expect(window.sessionStorage.getItem("fdf:players-draft:v1:org-1")).toBeNull();
  });

  it("no restaura un borrador de posiciones encima de preferencias nuevas del servidor", async () => {
    window.sessionStorage.setItem("fdf:players-draft:v1:org-1", JSON.stringify({ "player-1": {
      name: "Ana nueva", level: "6", preferredPosition: "GK", secondaryPosition: "FWD",
      originalName: "Ana Pérez", originalLevel: "3", originalPreferredPosition: "MID", originalSecondaryPosition: "DEF"
    } }));
    render(await AdminPlayersPage({ searchParams: Promise.resolve({ view: "edit" }) }));
    expect(screen.getByRole("textbox", { name: "Nombre de Ana Pérez" })).toHaveValue("Ana Pérez");
    expect(screen.getByRole("combobox", { name: "Posición preferida de Ana Pérez" })).toHaveValue("DEF");
    expect(screen.getByRole("combobox", { name: "Posición secundaria de Ana Pérez" })).toHaveValue("MID");
    expect(screen.getByText("La planilla está guardada.")).toBeVisible();
  });
});
