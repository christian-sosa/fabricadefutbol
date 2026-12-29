"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { rankPlayers } from "@/lib/domain/player-ranking";
import { calculateMatchRatingAdjustments, deriveWinnerTeam } from "@/lib/domain/rating";
import { buildMatchWhatsAppMessage } from "@/lib/share";

const players = ["Juan", "Manuel", "Nicolás", "Lucas", "Diego", "Pablo", "Martín", "Santi", "Agustín", "Tomás", "Fede", "Gonzalo"];
const tabs = ["Próximo partido", "Ranking", "Historial"] as const;
type DemoTab = (typeof tabs)[number];
const originalTeams = [[0, 2, 4, 6, 8, 10], [1, 3, 5, 7, 9, 11]];
const otherTeams = [[0, 3, 4, 7, 8, 11], [1, 2, 5, 6, 9, 10]];
const score = { a: 1, b: 2 };
const scoreline = `Equipo A ${score.a} — ${score.b} Equipo B`;
const message = buildMatchWhatsAppMessage({
  matchUrl: "[Enlace al partido de ejemplo]",
  scheduledAt: "2030-02-06T20:00:00.000Z",
  location: "Cancha del barrio",
  teamAName: "Equipo A",
  teamBName: "Equipo B"
});
const initialPlayers = players.map((name, index) => ({
  playerId: String(index), playerName: name, currentRating: index % 2 === 0 ? 1010 : 990,
  mvpCount: index === 0 ? 1 : 0, matchesPlayed: 1, wins: index % 2 === 0 ? 1 : 0,
  losses: index % 2 === 0 ? 0 : 1, displayOrder: index, delta: 0
}));

function simulateMatch(teams: number[][]) {
  const winnerTeam = deriveWinnerTeam(score.a, score.b);
  const ratingPlayer = (index: number) => ({
    id: initialPlayers[index].playerId,
    rating: initialPlayers[index].currentRating
  });
  const adjustments = calculateMatchRatingAdjustments({
    teamA: teams[0].map(ratingPlayer),
    teamB: teams[1].map(ratingPlayer),
    winnerTeam
  });
  return adjustments.map(({ playerId, team, ratingAfter, delta }) => {
    const player = initialPlayers[Number(playerId)];
    return {
      ...player,
      currentRating: ratingAfter,
      delta,
      matchesPlayed: player.matchesPlayed + 1,
      wins: player.wins + Number(team === winnerTeam),
      losses: player.losses + Number(winnerTeam !== "DRAW" && team !== winnerTeam)
    };
  });
}

function TeamSummary({ teams }: { teams: number[][] }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-800 pt-4">
      {teams.map((team, side) => (
        <p className="text-sm leading-relaxed text-slate-300" key={side}>
          <strong className="mb-1 block text-slate-100">Equipo {side ? "B" : "A"}</strong>
          {team.map((index) => players[index]).join(", ")}
        </p>
      ))}
    </div>
  );
}

export function DemoGroup() {
  const [tab, setTab] = useState<DemoTab>("Próximo partido");
  const [alternative, setAlternative] = useState(false);
  const [preview, setPreview] = useState(false);
  const [played, setPlayed] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const teams = alternative ? otherTeams : originalTeams;
  const demoRanking = rankPlayers(played ? simulateMatch(teams) : initialPlayers);

  function resetDemo() {
    setPlayed(false);
    setAlternative(false);
    setPreview(false);
    setTab("Próximo partido");
    nav.current?.focus();
  }

  return (
    <div className="space-y-4">
      <nav ref={nav} tabIndex={-1} aria-label="Secciones del grupo de ejemplo" className="grid grid-cols-3 gap-2">
        {tabs.map((item) => (
          <Button
            aria-pressed={tab === item}
            className="px-2 text-xs sm:text-sm"
            key={item}
            onClick={() => setTab(item)}
            variant={tab === item ? "primary" : "secondary"}
          >
            {item}
          </Button>
        ))}
      </nav>
      {tab === "Próximo partido" && played ? (
        <Card>
          <CardTitle>Resultado de ejemplo cargado</CardTitle>
          <p className="mt-2 font-semibold text-slate-100">{scoreline}</p>
          <TeamSummary teams={teams} />
          <Button className="mt-4 w-full" onClick={resetDemo}>Reiniciar demo</Button>
        </Card>
      ) : null}
      {tab === "Próximo partido" && !played ? (
        <Card className="p-4 sm:p-5">
          <CardTitle>Miércoles a las 20:00 · 6 vs 6</CardTitle>
          <p className="mt-2 text-sm text-slate-400">Fecha ilustrativa · cancha del barrio</p>
          <div className="mt-4 grid grid-cols-2 divide-x divide-slate-800 overflow-hidden rounded-xl border border-slate-800">
            {teams.map((team, index) => (
              <section key={index}>
                <h3 className="border-b border-slate-800 bg-slate-950/50 px-3 py-3 text-sm font-bold text-slate-100">Equipo {index === 0 ? "A" : "B"}</h3>
                <ul className="divide-y divide-slate-800/60 px-2 sm:px-3">
                  {team.map((playerIndex) => (
                    <li className="flex min-h-10 items-center justify-between gap-1 py-2 text-sm text-slate-200" key={playerIndex}>
                      <span>{players[playerIndex]}</span>
                      {playerIndex < 2 ? <abbr className="text-xs text-slate-400 no-underline" title="Arquero">Arq.</abbr> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Button onClick={() => setAlternative((value) => !value)} variant="secondary">
              Ver otra opción de equipos
            </Button>
            <Button aria-expanded={preview} onClick={() => setPreview(!preview)} variant="secondary">
              Vista previa de WhatsApp
            </Button>
          </div>
          <p aria-live="polite" className="mt-2 text-center text-xs text-slate-400">
            Opción {alternative ? "2" : "1"} de ejemplo. Los cambios no se guardan.
          </p>
          {preview ? (
            <section className="mt-3 rounded-xl bg-slate-950/60 p-4" aria-label="Vista previa de WhatsApp">
              <p className="text-xs font-semibold text-emerald-300">Solo vista previa · No se envía ningún mensaje</p>
              <p className="mt-3 whitespace-pre-line text-sm text-slate-100">{message}</p>
              <p className="mt-4 text-xs text-slate-400">Al abrir el enlace, el grupo ve estos equipos</p>
              <TeamSummary teams={teams} />
            </section>
          ) : null}
          <Button
            className="mt-4 w-full"
            onClick={() => {
              setPlayed(true);
              setTab("Ranking");
              nav.current?.focus();
            }}
          >
            Cargar resultado de ejemplo · {score.a} a {score.b}
          </Button>
        </Card>
      ) : null}
      {tab === "Ranking" ? (
        <Card className="p-4 sm:p-5">
          <CardTitle>Ranking de ejemplo</CardTitle>
          {played ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div role="status">
                <p className="font-semibold text-slate-100">{scoreline}</p>
                <p className="mt-1 text-sm text-slate-300">La columna «Cambio» muestra los puntos de este partido.</p>
              </div>
              <Button variant="secondary" onClick={resetDemo}>Reiniciar demo</Button>
            </div>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Ganó el equipo A. Juan fue figura y suma los mismos puntos que sus compañeros. Queda primero por el desempate de figuras.
            </p>
          )}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Rendimiento de los 12 jugadores del grupo de ejemplo</caption>
              <thead className="text-xs text-slate-400">
                <tr>
                  <th className="py-3 pr-2" scope="col">Jugador</th>
                  <th className="p-2 text-right" scope="col">Puntos</th>
                  {played ? <th className="p-2 text-right" scope="col">Cambio</th> : null}
                  <th className="py-3 pl-2 text-right" scope="col">Figuras</th>
                  <th className="hidden p-2 text-right sm:table-cell" scope="col">PJ</th>
                  <th className="hidden p-2 text-right sm:table-cell" scope="col">Ganados</th>
                  <th className="hidden p-2 text-right sm:table-cell" scope="col">Perdidos</th>
                </tr>
              </thead>
              <tbody>
                {demoRanking.map((player) => (
                  <tr className="border-t border-slate-800" key={player.playerId}>
                    <td className="py-3 pr-2 font-semibold text-slate-100">{player.playerName}</td>
                    <td className="p-2 text-right font-semibold tabular-nums">{player.currentRating}</td>
                    {played ? (
                      <td className={`p-2 text-right font-semibold tabular-nums ${player.delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                        {player.delta > 0 ? "+" : ""}{player.delta}
                      </td>
                    ) : null}
                    <td className="py-3 pl-2 text-right tabular-nums text-slate-300">{player.mvpCount}</td>
                    <td className="hidden p-2 text-right tabular-nums text-slate-400 sm:table-cell">{player.matchesPlayed}</td>
                    <td className="hidden p-2 text-right tabular-nums text-slate-400 sm:table-cell">{player.wins}</td>
                    <td className="hidden p-2 text-right tabular-nums text-slate-400 sm:table-cell">{player.losses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      {tab === "Historial" && played ? (
        <Card>
          <CardTitle>Último partido · simulación</CardTitle>
          <p className="mt-4 text-center text-xl font-black tabular-nums text-slate-100 sm:text-2xl">{scoreline}</p>
          <TeamSummary teams={teams} />
          <Button className="mt-4 w-full" onClick={resetDemo} variant="secondary">Reiniciar demo</Button>
        </Card>
      ) : null}
      {tab === "Historial" ? (
        <Card className="p-4 sm:p-5">
          <CardTitle>{played ? "Partido anterior" : "Último partido"} · ejemplo</CardTitle>
          <p className="mt-4 text-center text-xl font-black tabular-nums text-slate-100 sm:text-2xl">Equipo A 3 — 2 Equipo B</p>
          <p className="mt-3 text-center text-sm font-semibold text-amber-200">Figura: Juan</p>
          <TeamSummary teams={originalTeams} />
          <p className="mt-4 text-xs leading-relaxed text-slate-400">La figura del partido es opcional, se cuenta en la temporada y no suma puntos.</p>
        </Card>
      ) : null}
    </div>
  );
}
