import { act, render as renderUi, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { RankingTableQuery } from "@/components/ranking/ranking-table-query";
import type { PlayerComputedStats } from "@/types/domain";

function render(element: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  renderUi(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return client;
}

const players: PlayerComputedStats[] = [
  {
    playerId: "player-lucas",
    playerName: "LucasDias",
    currentRating: 1030,
    initialRank: 2,
    currentRank: 1,
    matchesPlayed: 6,
    wins: 4,
    draws: 0,
    losses: 2,
    winRate: 66.67,
    streak: "W1",
    recentResults: ["V", "D", "V", "E", "V"],
    goals: 0,
    assists: 0,
    mvpCount: 1
  },
  {
    playerId: "player-gonza",
    playerName: "GonzaMastro",
    currentRating: 1030,
    initialRank: 1,
    currentRank: 2,
    matchesPlayed: 4,
    wins: 3,
    draws: 1,
    losses: 0,
    winRate: 90,
    streak: "W1",
    recentResults: ["V", "V", "E", "V"],
    goals: 0,
    assists: 0,
    mvpCount: 4
  },
  {
    playerId: "player-gabi",
    playerName: "Gabi Lamine",
    currentRating: 1020,
    initialRank: 3,
    currentRank: 3,
    matchesPlayed: 7,
    wins: 6,
    draws: 0,
    losses: 1,
    winRate: 85.71,
    streak: "W3",
    recentResults: [],
    goals: 0,
    assists: 0,
    mvpCount: 2
  }
];

function getBodyRows() {
  const table = screen.getByRole("table");
  return within(table).getAllByRole("row").slice(1);
}

describe("RankingTableQuery", () => {
  it("no muestra una barra de estado arriba del encabezado cuando la tabla esta al dia", () => {
    render(<RankingTableQuery initialPlayers={players} organizationId="org-1" />);

    expect(screen.queryByText("Tabla al dia")).not.toBeInTheDocument();
  });

  it("permite ordenar por estadisticas sin perder el ranking actual", async () => {
    const user = userEvent.setup();
    render(<RankingTableQuery initialPlayers={players} organizationId="org-1" />);

    expect(getBodyRows()[0]).toHaveTextContent("#1");
    expect(getBodyRows()[0]).toHaveTextContent("GonzaMastro");
    const mobileLeader = screen.getAllByText("GonzaMastro")[0].closest("article");
    expect(mobileLeader).toHaveTextContent("1");

    await user.click(within(screen.getByRole("table")).getByRole("button", { name: /PG/ }));

    expect(getBodyRows()[0]).toHaveTextContent("#3");
    expect(getBodyRows()[0]).toHaveTextContent("Gabi Lamine");

    await user.click(within(screen.getByRole("table")).getByRole("button", { name: /Figuras/ }));

    expect(getBodyRows()[0]).toHaveTextContent("#1");
    expect(getBodyRows()[0]).toHaveTextContent("GonzaMastro");
    const firstRowCells = within(getBodyRows()[0]).getAllByRole("cell");
    expect(firstRowCells).toHaveLength(9);
    expect(firstRowCells.at(-2)).toHaveTextContent("4");
    expect(within(firstRowCells.at(-1) as HTMLElement).getByRole("img")).toHaveAccessibleName(
      "Últimos 5 partidos: victoria, victoria, empate, victoria. El más reciente está a la derecha."
    );
  });

  it("muestra la forma reciente con letras y colores sin depender de Efectividad", async () => {
    const user = userEvent.setup();
    render(<RankingTableQuery initialPlayers={players} organizationId="org-1" />);

    const lucasRow = getBodyRows().find((row) => row.textContent?.includes("LucasDias")) as HTMLElement;
    const formCell = within(lucasRow).getAllByRole("cell").at(-1) as HTMLElement;
    const resultBadges = within(formCell).getAllByTitle(/Victoria|Empate|Derrota/);

    expect(resultBadges.map((badge) => badge.textContent)).toEqual(["V", "D", "V", "E", "V"]);
    expect(within(formCell).getAllByTitle("Victoria")[0]).toHaveClass("bg-emerald-400");
    expect(within(formCell).getByTitle("Empate")).toHaveClass("bg-amber-300");
    expect(within(formCell).getByTitle("Derrota")).toHaveClass("bg-rose-500");
    expect(screen.queryByRole("button", { name: /Efectividad/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Efectividad")).not.toBeInTheDocument();

    const mobilePlayerName = screen.getAllByText("Gabi Lamine")[0];
    const mobileCard = mobilePlayerName.closest("article");
    expect(mobileCard).not.toBeNull();
    await user.click(within(mobileCard as HTMLElement).getByLabelText(/^Estadísticas de Gabi Lamine:/));
    expect(within(mobileCard as HTMLElement).getByRole("img", { name: /sin partidos jugados/ })).toBeInTheDocument();
  });

  it("muestra PJ, figuras y puntos en la fila móvil y conserva el detalle al cambiar el orden", async () => {
    const user = userEvent.setup();
    const lucas = { ...players[0], mvpCount: 0, lastPlayedAt: "2027-01-10T20:00:00Z", matchesSinceLastPlayed: 0 };
    render(<RankingTableQuery initialPlayers={[lucas, players[1]]} organizationId="org-1" />);
    const summary = screen.getByLabelText(/^Estadísticas de LucasDias:/);
    expect(within(summary).getByText("6")).toBeVisible();
    expect(within(summary).getByText("0")).toBeVisible();
    expect(within(summary).getByText("1030")).toBeVisible();
    const row = within(summary.closest("article")!);
    expect(row.getByText("10/01/2027")).not.toBeVisible();
    await user.click(summary);
    expect(row.getByText("10/01/2027")).toBeVisible();
    expect(row.getByRole("button", { name: "Ver foto de LucasDias" })).toBeVisible();
    await user.selectOptions(screen.getByRole("combobox", { name: "Ordenar ranking por" }), "pj");
    const leader = screen.getAllByRole("article")[0];
    expect(leader).toHaveTextContent("LucasDias");
    expect(within(leader).getByText("PG")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cambiar a orden ascendente" }));
    expect(screen.getAllByRole("article")[0]).toHaveTextContent("GonzaMastro");
    expect(row.getByText("10/01/2027")).toBeVisible();
  });

  it("conserva el ranking disponible y permite reintentar un error de actualización", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "Sin conexión" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ organizationId: "org-1", standings: [players[2]], matchCount: 11 }));
    vi.stubGlobal("fetch", fetcher);
    const client = render(<RankingTableQuery initialPlayers={players} initialMatchCount={10} organizationId="org-1" season="all"
      toolbar={{ groupName: "Mi grupo", organizationSlug: "mi-grupo", seasons: [], baseUrl: "https://example.test" }} />);
    await act(() => client.invalidateQueries());
    expect(await screen.findByRole("alert")).toHaveTextContent("últimos datos disponibles");
    expect(screen.getByText("10 partidos")).toBeVisible();
    expect(getBodyRows()[0]).toHaveTextContent("GonzaMastro");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(getBodyRows()[0]).toHaveTextContent("Gabi Lamine"));
    expect(screen.getByText("11 partidos")).toBeVisible();
    expect(screen.queryByText("10 partidos")).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("oculta inactivos de entrada sin cambiar los puestos y mantiene lesionados en ambas vistas", async () => {
    const user = userEvent.setup();
    const activityPlayers: PlayerComputedStats[] = players.map((player) => ({
      ...player,
      isAbsent: player.playerId !== "player-lucas",
      isInjured: player.playerId === "player-gabi",
      matchesSinceLastPlayed: player.playerId === "player-lucas" ? 1 : 8,
      lastPlayedAt: "2026-09-18T01:00:00.000Z"
    }));
    render(<RankingTableQuery initialPlayers={activityPlayers} organizationId="org-1" />);

    expect(getBodyRows()).toHaveLength(2);
    const checkbox = screen.getByRole("checkbox", { name: "Incluir inactivos" });
    expect(checkbox).not.toBeChecked();
    expect(screen.queryByText("GonzaMastro")).not.toBeInTheDocument();
    expect(getBodyRows()[0]).toHaveTextContent("#2");
    expect(getBodyRows()[0]).toHaveTextContent("LucasDias");
    expect(getBodyRows()[1]).toHaveTextContent("#3");
    expect(getBodyRows()[1]).toHaveTextContent("Gabi Lamine");
    expect(getBodyRows()[1]).toHaveTextContent("Lesionado");
    expect(getBodyRows()[1]).not.toHaveTextContent("Inactivo");
    expect(screen.getByLabelText(/^Estadísticas de Gabi Lamine: puesto 3,.*lesionado$/)).toBeInTheDocument();
    expect(screen.getByText("Mostrando 2 de 3 jugadores · Se conservan los puestos")).toBeInTheDocument();

    await user.click(within(screen.getByRole("table")).getByRole("button", { name: "PG" }));
    expect(getBodyRows()[0]).toHaveTextContent("Gabi Lamine");
    expect(getBodyRows()[0]).toHaveTextContent("#3");

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(getBodyRows()).toHaveLength(3);
    expect(screen.getAllByText("Inactivo")).toHaveLength(2);
    expect(screen.getAllByText("Lesionado")).toHaveLength(2);
    expect(screen.queryByText(/Se conservan los puestos/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("GonzaMastro")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Estadísticas de GonzaMastro: puesto 1,/)).toBeInTheDocument();
    await user.click(checkbox);
    expect(screen.queryByText("GonzaMastro")).not.toBeInTheDocument();
    expect(getBodyRows()[0]).toHaveTextContent("#3");
  });

  it("muestra la fecha de cancha sin correr el día al consultar otra temporada y distingue sin debut", async () => {
    const activityPlayers: PlayerComputedStats[] = [
      { ...players[0], lastPlayedAt: "2026-09-18T01:00:00.000Z", matchesSinceLastPlayed: 8, isAbsent: true },
      { ...players[1], matchesPlayed: 0, lastPlayedAt: null, matchesSinceLastPlayed: 1, isAbsent: true }
    ];
    render(<RankingTableQuery initialPlayers={activityPlayers} organizationId="org-1" season="2024" />);

    const checkbox = screen.getByRole("checkbox", { name: "Incluir inactivos" });
    expect(checkbox).not.toBeChecked();
    await userEvent.click(checkbox);
    expect(screen.getAllByText("8 partidos sin jugar")).toHaveLength(2);
    expect(screen.getAllByText("18/09/2026")).toHaveLength(2);
    expect(screen.getAllByText("1 partido sin jugar")).toHaveLength(2);
    expect(screen.getAllByText("Sin debut")).toHaveLength(2);
    expect(checkbox).toHaveAccessibleDescription(
      "Inactivo: 8 partidos finalizados seguidos sin jugar o 1 mes calendario desde el último partido. Sin debut, se considera inactivo. Los lesionados siguen visibles. La actividad es actual, independientemente de la temporada elegida."
    );
    const help = screen.getByRole("button", { name: "Cómo se determina la inactividad" });
    const description = screen.getByText(/^Inactivo: 8 partidos/);
    expect(description).not.toBeVisible();
    await userEvent.click(help);
    expect(help).toHaveAttribute("aria-expanded", "true");
    expect(description).toBeVisible();
    await userEvent.click(help);
    expect(description).not.toBeVisible();
    expect(checkbox).toBeChecked();
  });

  it("filtra la inactividad por un mes aunque no haya nuevos partidos y conserva al lesionado", async () => {
    const activityPlayers: PlayerComputedStats[] = [
      { ...players[0], lastPlayedAt: "2026-08-10T21:00:00.000Z", matchesSinceLastPlayed: 0, isAbsent: true, isInjured: false },
      { ...players[1], lastPlayedAt: "2026-08-10T21:00:00.000Z", matchesSinceLastPlayed: 0, isAbsent: false, isInjured: true },
      { ...players[2], lastPlayedAt: "2026-09-17T21:00:00.000Z", matchesSinceLastPlayed: 7, isAbsent: false, isInjured: false }
    ];
    render(<RankingTableQuery initialPlayers={activityPlayers} organizationId="org-1" />);

    expect(screen.queryByText("LucasDias")).not.toBeInTheDocument();
    expect(getBodyRows()).toHaveLength(2);
    expect(getBodyRows()[0]).toHaveTextContent("GonzaMastro");
    expect(getBodyRows()[0]).toHaveTextContent("Lesionado");
    expect(getBodyRows()[1]).toHaveTextContent("Gabi Lamine");
    expect(getBodyRows()[1]).toHaveTextContent("#3");
    expect(getBodyRows()[1]).toHaveTextContent("7 partidos sin jugar");
    await userEvent.click(screen.getByRole("checkbox", { name: "Incluir inactivos" }));
    expect(screen.getAllByText("Inactivo")).toHaveLength(2);
    expect(screen.getByLabelText(/^Estadísticas de LucasDias: puesto 2,.*inactivo$/)).toBeInTheDocument();
  });

  it("excluye de inmediato a quien no debutó aunque no se hayan jugado partidos y mantiene al lesionado sin debut", async () => {
    const withoutDebut = { matchesPlayed: 0, wins: 0, draws: 0, losses: 0, mvpCount: 0, recentResults: [], lastPlayedAt: null, matchesSinceLastPlayed: 0 };
    const activityPlayers: PlayerComputedStats[] = [
      { ...players[0], ...withoutDebut, isAbsent: true, isInjured: false },
      { ...players[1], ...withoutDebut, isAbsent: false, isInjured: true },
      { ...players[2], lastPlayedAt: "2026-09-17T21:00:00.000Z", matchesSinceLastPlayed: 0, isAbsent: false, isInjured: false }
    ];
    render(<RankingTableQuery initialPlayers={activityPlayers} organizationId="org-1" />);

    expect(screen.queryByText("LucasDias")).not.toBeInTheDocument();
    expect(getBodyRows()).toHaveLength(2);
    const injuredRow = getBodyRows().find((row) => row.textContent?.includes("GonzaMastro"))!;
    expect(injuredRow).toHaveTextContent("Sin debut");
    expect(injuredRow).toHaveTextContent("Lesionado");
    expect(injuredRow).not.toHaveTextContent("Inactivo");
    await userEvent.click(screen.getByRole("checkbox", { name: "Incluir inactivos" }));
    expect(screen.getAllByText("Inactivo")).toHaveLength(2);
    expect(screen.getAllByText("Sin debut")).toHaveLength(4);
  });

  it("no inventa datos de actividad cuando un ranking anterior no los incluye", () => {
    render(<RankingTableQuery initialPlayers={players} organizationId="org-1" />);

    expect(screen.queryByText("Sin debut")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Último:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^\d+ partidos? sin jugar$/)).not.toBeInTheDocument();
    expect(screen.queryByText("Inactivo")).not.toBeInTheDocument();
    expect(screen.queryByText("Lesionado")).not.toBeInTheDocument();
  });

  it("explica cómo recuperar las filas cuando el filtro oculta a todos", async () => {
    const user = userEvent.setup();
    render(<RankingTableQuery initialPlayers={players.map((player) => ({ ...player, isAbsent: true }))} organizationId="org-1" />);

    expect(screen.getAllByText("No hay jugadores activos. Marcá «Incluir inactivos» para ver el ranking.")).toHaveLength(2);
    expect(screen.queryByText("No hay jugadores para este grupo.")).not.toBeInTheDocument();
    expect(screen.getByText("Mostrando 0 de 3 jugadores · Se conservan los puestos")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Incluir inactivos" }));
    expect(getBodyRows()).toHaveLength(3);
  });

  it("mantiene el estado vacío del grupo al activar el filtro sin jugadores", async () => {
    render(<RankingTableQuery initialPlayers={[]} organizationId="org-1" />);

    expect(screen.getAllByText("No hay jugadores para este grupo.")).toHaveLength(2);
    expect(screen.queryByText(/Se conservan los puestos/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Incluir inactivos" }));

    expect(screen.getAllByText("No hay jugadores para este grupo.")).toHaveLength(2);
    expect(screen.queryByText(/No hay jugadores activos/)).not.toBeInTheDocument();
  });
});
