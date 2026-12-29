"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { buildSeasonHref, selectedSeasonOption } from "@/components/groups/season-filter-links";
import { RankingActionsRow, type RankingToolbar } from "@/components/ranking/ranking-actions-row";
import { Card } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { PlayerPhotoModalTrigger } from "@/components/ui/player-photo-modal-trigger";
import { PlayerInjuryBadge } from "@/components/ui/player-injury-badge";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { useOrganizationStandingsQuery } from "@/lib/query/hooks";
import { rankPlayers } from "@/lib/domain/player-ranking";
import { ABSENT_MATCH_THRESHOLD } from "@/lib/domain/player-activity";
import { formatMatchDateTime } from "@/lib/match-datetime";
import { QueryFeedback } from "@/components/ui/query-feedback";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn, formatRendimiento } from "@/lib/utils";
import type { PlayerComputedStats, PlayerRecentResult } from "@/types/domain";

const PODIUM_RANK_STYLES: Record<number, string> = {
  1: "border-amber-300/70 bg-amber-400/20 text-amber-200",
  2: "border-slate-300/70 bg-slate-300/20 text-slate-100",
  3: "border-orange-300/70 bg-orange-400/20 text-orange-200"
};

const RECENT_RESULT_STYLES: Record<PlayerRecentResult, { label: string; className: string }> = {
  V: {
    label: "Victoria",
    className: "border-emerald-300/80 bg-emerald-400 text-emerald-950"
  },
  E: {
    label: "Empate",
    className: "border-amber-200/80 bg-amber-300 text-amber-950"
  },
  D: {
    label: "Derrota",
    className: "border-rose-300/80 bg-rose-500 text-white"
  }
};

const RECENT_RESULTS_LIMIT = 5;
const MOBILE_COLUMNS = "grid grid-cols-[1.25rem_minmax(0,1fr)_2rem_3rem_2.75rem_1rem] items-center gap-x-0.5 px-2 min-[370px]:gap-x-1.5 min-[370px]:px-3 sm:grid-cols-[2rem_minmax(0,1fr)_4rem_5rem_5rem_1rem]";

const STAT_CARDS = [
  { key: "matchesPlayed", label: "PJ" },
  { key: "wins", label: "PG" },
  { key: "draws", label: "PE" },
  { key: "losses", label: "PP" }
] as const;

type SortKey = "rank" | "player" | "rating" | "pj" | "pg" | "pe" | "pp" | "mvp";
type SortDirection = "asc" | "desc";

const SORTABLE_COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "rank", label: "# Actual" },
  { key: "player", label: "Jugador" },
  { key: "rating", label: "Rendimiento" },
  { key: "pj", label: "PJ" },
  { key: "pg", label: "PG" },
  { key: "pe", label: "PE" },
  { key: "pp", label: "PP" },
  { key: "mvp", label: "Figuras" }
];

type RankingTableQueryProps = {
  organizationId: string | null;
  season?: string;
  initialPlayers?: PlayerComputedStats[];
  initialMatchCount?: number | null;
  highlightedPlayerId?: string;
  toolbar?: RankingToolbar;
};

function getInitialSortDirection(sortKey: SortKey): SortDirection {
  return sortKey === "rank" || sortKey === "player" ? "asc" : "desc";
}

function readSortableValue(player: PlayerComputedStats, sortKey: SortKey) {
  switch (sortKey) {
    case "rank":
      return player.currentRank;
    case "player":
      return player.playerName;
    case "rating":
      return player.currentRating;
    case "pj":
      return player.matchesPlayed;
    case "pg":
      return player.wins;
    case "pe":
      return player.draws;
    case "pp":
      return player.losses;
    case "mvp":
      return player.mvpCount ?? 0;
  }
}

function compareSortableValues(left: string | number, right: string | number) {
  if (typeof left === "string" || typeof right === "string") {
    return String(left).localeCompare(String(right), "es");
  }

  return left - right;
}

function sortRankingPlayers(players: PlayerComputedStats[], sortKey: SortKey, sortDirection: SortDirection) {
  return [...players].sort((left, right) => {
    const rawDiff = compareSortableValues(readSortableValue(left, sortKey), readSortableValue(right, sortKey));
    if (rawDiff !== 0) return sortDirection === "asc" ? rawDiff : -rawDiff;

    const rankDiff = left.currentRank - right.currentRank;
    if (rankDiff !== 0) return rankDiff;
    return left.playerName.localeCompare(right.playerName, "es");
  });
}

function SortLabel({
  active,
  direction,
  label
}: {
  active: boolean;
  direction: SortDirection;
  label: string;
}) {
  return (
    <>
      <span>{label}</span>
      <span aria-hidden="true" className="inline-flex w-3 justify-center text-[11px] leading-none">
        {active ? (direction === "desc" ? "↓" : "↑") : ""}
      </span>
    </>
  );
}

function RecentResults({ results, className }: { results?: PlayerRecentResult[]; className?: string }) {
  const recentResults = results?.slice(-RECENT_RESULTS_LIMIT) ?? [];
  const emptySlots = RECENT_RESULTS_LIMIT - recentResults.length;
  const readableResults = recentResults.length
    ? recentResults.map((result) => RECENT_RESULT_STYLES[result].label.toLowerCase()).join(", ")
    : "sin partidos jugados";

  return (
    <div
      aria-label={`Últimos ${RECENT_RESULTS_LIMIT} partidos: ${readableResults}. El más reciente está a la derecha.`}
      className={cn("flex items-center justify-end gap-1 sm:gap-1.5", className)}
      role="img"
    >
      {Array.from({ length: emptySlots }, (_, index) => (
        <span
          aria-hidden="true"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/65 text-xs font-black text-slate-600"
          key={`empty-${index}`}
        >
          –
        </span>
      ))}
      {recentResults.map((result, index) => {
        const resultStyle = RECENT_RESULT_STYLES[result];
        return (
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-black shadow-sm",
              resultStyle.className
            )}
            key={`${result}-${index}`}
            title={resultStyle.label}
          >
            {result}
          </span>
        );
      })}
    </div>
  );
}

function PlayerActivity({ player }: { player: PlayerComputedStats }) {
  const lastPlayedDate = player.lastPlayedAt ? new Date(player.lastPlayedAt) : null;
  const lastPlayedLabel = lastPlayedDate && !Number.isNaN(lastPlayedDate.getTime())
    ? formatMatchDateTime(lastPlayedDate).split(" ")[0]
    : null;
  const matchesWithoutPlaying = player.matchesSinceLastPlayed;
  const isAbsent = player.isAbsent && !player.isInjured;

  if (!player.isInjured && !isAbsent && !(typeof matchesWithoutPlaying === "number" && matchesWithoutPlaying > 0) && !lastPlayedLabel && player.lastPlayedAt !== null) {
    return null;
  }

  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-normal text-muted">
      {player.isInjured ? <PlayerInjuryBadge /> : isAbsent ? (
        <span className="inline-flex rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 font-medium text-amber-200">Inactivo</span>
      ) : null}
      {typeof matchesWithoutPlaying === "number" && matchesWithoutPlaying > 0 ? (
        <span className="block">{matchesWithoutPlaying} {matchesWithoutPlaying === 1 ? "partido sin jugar" : "partidos sin jugar"}</span>
      ) : null}
      {lastPlayedLabel ? (
        <span className="block">Último: <time dateTime={player.lastPlayedAt ?? undefined}>{lastPlayedLabel}</time></span>
      ) : player.lastPlayedAt === null ? <span className="block">Sin debut</span> : null}
    </span>
  );
}

export function RankingTableQuery({ organizationId, initialPlayers, initialMatchCount = null, season = "current", toolbar, highlightedPlayerId }: RankingTableQueryProps) {
  // Keep a refetch on the same season as the visible label until the year refreshes.
  const period = selectedSeasonOption(toolbar?.seasons ?? [], season)?.id ?? season;
  const { data, isFetching, isError, refetch } = useOrganizationStandingsQuery({
    organizationId,
    season: period,
    initialData: organizationId && initialPlayers ? { organizationId, standings: initialPlayers, matchCount: initialMatchCount } : undefined
  });

  const players = useMemo(() => rankPlayers(data?.standings ?? initialPlayers ?? []), [data, initialPlayers]);
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const highlighted = players.find((player) => player.playerId === highlightedPlayerId);
  const showAbsentForSelection = Boolean(highlighted?.isAbsent && !highlighted.isInjured);
  const [includeAbsent, setIncludeAbsent] = useState(showAbsentForSelection);
  const selectedSummary = useRef<HTMLElement>(null);
  const selectedRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (!highlightedPlayerId) return;
    const frame = requestAnimationFrame(() => {
      const target = selectedSummary.current?.getClientRects().length ? selectedSummary.current : selectedRow.current;
      target?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [highlightedPlayerId]);

  const selectionNote = showAbsentForSelection ? (
    <p className="text-xs font-normal text-emerald-200">Incluimos inactivos para mostrarte a este jugador. El filtro solo cambia en esta vista.</p>
  ) : null;
  const [showActivityHelp, setShowActivityHelp] = useState(false);
  const activityDescriptionId = useId();
  const activePlayers = useMemo(() => players.filter((player) => !player.isAbsent || player.isInjured), [players]);
  const absentCount = players.length - activePlayers.length;
  const visiblePlayers = includeAbsent ? players : activePlayers;
  const hasHiddenPlayers = visiblePlayers.length < players.length;

  const sortedPlayers = useMemo(
    () => sortRankingPlayers(visiblePlayers, sortKey, sortDirection),
    [visiblePlayers, sortDirection, sortKey]
  );

  const emptyMessage = isFetching
    ? "Cargando ranking..."
    : hasHiddenPlayers
      ? "No hay jugadores activos. Marcá «Incluir inactivos» para ver el ranking."
      : "No hay jugadores para este grupo.";

  const onSort = (nextSortKey: SortKey) => {
    if (nextSortKey === sortKey) {
      setSortDirection((current) => (current === "desc" ? "asc" : "desc"));
      return;
    }

    setSortKey(nextSortKey);
    setSortDirection(getInitialSortDirection(nextSortKey));
  };

  function profileLink(player: PlayerComputedStats) {
    if (!toolbar) return null;
    return (
      <Link aria-label={`Ver perfil de ${player.playerName}`}
        className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline lg:min-h-7 lg:text-xs"
        href={buildSeasonHref(`/players/${encodeURIComponent(player.playerId)}`, toolbar.organizationSlug, period)}
        prefetch={false}>
        Ver perfil
      </Link>
    );
  }

  const table = (
    <Card className="overflow-hidden border-slate-800 bg-slate-900/85 p-0">
      <QueryFeedback error={isError} fetching={isFetching} hasData={Boolean(players.length)} onRetry={refetch} />

      <div className="border-b border-slate-800 pl-2 min-[370px]:pl-3 lg:px-4">
        <div className="flex flex-wrap items-center justify-between">
          <div className="flex items-center">
            <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-200 min-[370px]:text-sm">
              <input
                aria-describedby={activityDescriptionId}
                checked={includeAbsent}
                className="h-4 w-4 accent-emerald-400"
                onChange={(event) => setIncludeAbsent(event.target.checked)}
                type="checkbox"
              />
              Incluir inactivos
              {absentCount > 0 ? <span aria-hidden="true" className="hidden text-xs text-muted min-[370px]:inline">({absentCount})</span> : null}
            </label>
            <button
              aria-controls={activityDescriptionId}
              aria-expanded={showActivityHelp}
              aria-label="Cómo se determina la inactividad"
              className="inline-flex h-11 w-11 items-center justify-center text-muted hover:text-foreground aria-expanded:text-accent"
              onClick={() => setShowActivityHelp(!showActivityHelp)}
              type="button"
            >
              <svg aria-hidden="true" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5m0-9v.5" />
              </svg>
            </button>
          </div>
          <div className="flex items-center lg:hidden">
            <Select
              aria-label="Ordenar ranking por"
              className="w-20 border-0 bg-transparent px-1 text-sm min-[370px]:w-24 [&>option]:bg-slate-900"
              onChange={(event) => {
                const key = event.target.value as SortKey;
                setSortKey(key);
                setSortDirection(getInitialSortDirection(key));
              }}
              value={sortKey}
            >
              {SORTABLE_COLUMNS.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.key === "rank" ? "Puesto" : column.key === "rating" ? "Puntos" : column.label}
                </option>
              ))}
            </Select>
            <Button
              aria-label={sortDirection === "desc" ? "Cambiar a orden ascendente" : "Cambiar a orden descendente"}
              className="w-11 border-0 bg-transparent px-0 text-lg"
              onClick={() => setSortDirection((value) => value === "desc" ? "asc" : "desc")}
              variant="secondary"
            >
              {sortDirection === "desc" ? "↓" : "↑"}
            </Button>
          </div>
        </div>
        <p className="max-w-3xl pb-3 pr-3 text-xs leading-relaxed text-muted" hidden={!showActivityHelp} id={activityDescriptionId}>
          Inactivo: {ABSENT_MATCH_THRESHOLD} partidos finalizados seguidos sin jugar o 1 mes calendario desde el último partido. Sin debut, se considera inactivo. Los lesionados siguen visibles. La actividad es actual, independientemente de la temporada elegida.
        </p>
        {hasHiddenPlayers ? <p aria-live="polite" className="pb-2 pr-2 text-xs text-muted">Mostrando {sortedPlayers.length} de {players.length} jugadores · Se conservan los puestos</p> : null}
      </div>

      <div className="lg:hidden">
        <div aria-hidden="true" className={cn(MOBILE_COLUMNS, "bg-slate-800/60 py-2 text-center text-xs font-semibold text-slate-300")}>
          <span>#</span>
          <span className="text-left">Jugador</span>
          <span>PJ</span>
          <span>Figuras</span>
          <span className="text-right">Pts</span>
        </div>

        <div className="divide-y divide-border">
          {sortedPlayers.map((player) => {
            const rank = player.currentRank;
            const figures = player.mvpCount ?? 0;
            const matchesLabel = player.matchesPlayed === 1 ? "1 partido" : `${player.matchesPlayed} partidos`;
            const figuresLabel = figures === 1 ? "1 figura" : `${figures} figuras`;
            const activityAlert = player.isInjured || player.isAbsent || (player.matchesSinceLastPlayed ?? 0) > 0;
            return (
              <article className={cn("min-w-0", player.playerId === highlightedPlayerId && "border-l-2 border-l-emerald-300 bg-emerald-950/40")} key={player.playerId}>
                <details className="group" open={player.playerId === highlightedPlayerId || undefined}>
                  <summary
                    ref={player.playerId === highlightedPlayerId ? selectedSummary : undefined}
                    aria-label={`Estadísticas de ${player.playerName}: puesto ${rank}, ${formatRendimiento(player.currentRating)} puntos, ${matchesLabel}, ${figuresLabel}${player.isInjured ? ", lesionado" : player.isAbsent ? ", inactivo" : ""}`}
                    className={cn(MOBILE_COLUMNS, "min-h-[52px] cursor-pointer list-none py-2 text-center text-sm tabular-nums hover:bg-slate-800/40 group-open:bg-slate-800/40 [&::-webkit-details-marker]:hidden")}
                  >
                    <span className={cn("text-xs font-semibold", rank === 1 ? "text-accent" : "text-muted")}>
                      {rank}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-left min-[370px]:gap-2">
                      <PlayerAvatar className="hidden max-h-7 max-w-7 min-[370px]:block min-[400px]:max-h-8 min-[400px]:max-w-8" hasPhoto={player.photoPath === undefined ? undefined : Boolean(player.photoPath)} name={player.playerName} photoUpdatedAt={player.photoUpdatedAt} playerId={player.playerId} size="sm" />
                      <span className="min-w-0 font-semibold text-foreground [overflow-wrap:anywhere]">{player.playerName}</span>
                    </span>
                    <span className="text-slate-200">{player.matchesPlayed}</span>
                    <span className="text-slate-200">{figures}</span>
                    <span className="text-right text-base font-bold">{formatRendimiento(player.currentRating)}</span>
                    <svg aria-hidden="true" className="h-4 w-4 text-muted group-open:rotate-180" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                    {activityAlert ? <span className="col-span-full text-left"><PlayerActivity player={player} /></span> : null}
                  </summary>
                  <div className="space-y-3 rounded-lg bg-slate-950 p-3 pb-4">
                    {player.playerId === highlightedPlayerId ? selectionNote : null}
                    {!activityAlert ? <PlayerActivity player={player} /> : null}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-300">Últimos 5</p>
                      <p className="text-xs text-muted">Reciente a la derecha</p>
                    </div>
                    <RecentResults className="justify-start" results={player.recentResults} />
                    <dl className="grid grid-cols-4 gap-2 text-center text-sm">
                      {STAT_CARDS.map((item) => (
                        <div key={item.key}>
                          <dt className="text-xs text-muted">{item.label}</dt>
                          <dd className="mt-1 font-semibold text-slate-100">{player[item.key]}</dd>
                        </div>
                      ))}
                    </dl>
                    {player.photoPath !== null ? <PlayerPhotoModalTrigger avatarSize="sm" hasPhoto={player.photoPath === undefined ? undefined : Boolean(player.photoPath)} photoUpdatedAt={player.photoUpdatedAt} playerId={player.playerId} playerName={player.playerName} showPhotoLabel /> : null}
                    {profileLink(player)}
                  </div>
                </details>
              </article>
            );
          })}

          {!sortedPlayers.length && !isError ? (
            <p className="rounded-2xl border border-slate-800 bg-slate-950/70 px-4 py-6 text-sm text-slate-400 sm:col-span-2">
              {emptyMessage}
            </p>
          ) : null}
        </div>
      </div>

      <div className="hidden lg:block">
        <Table className="table-fixed text-sm text-slate-100">
          <colgroup>
            <col className="w-[7%]" />
            <col className="w-[24%]" />
            <col className="w-[13%]" />
            <col className="w-[6%]" />
            <col className="w-[6%]" />
            <col className="w-[6%]" />
            <col className="w-[6%]" />
            <col className="w-[8%]" />
            <col className="w-[24%]" />
          </colgroup>
          <THead className="bg-slate-800/90 text-slate-300">
            <tr>
              {SORTABLE_COLUMNS.map((column) => {
                const isActive = sortKey === column.key;
                return (
                  <TH
                    aria-sort={isActive ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}
                    className="px-3 py-1.5 text-[11px] font-bold uppercase text-slate-400"
                    key={column.key}
                  >
                    <button
                      className={cn(
                        "inline-flex min-h-8 items-center gap-1 whitespace-nowrap text-left uppercase transition hover:text-emerald-300",
                        isActive ? "text-emerald-300" : "text-slate-400"
                      )}
                      onClick={() => onSort(column.key)}
                      type="button"
                    >
                      <SortLabel active={isActive} direction={sortDirection} label={column.label} />
                    </button>
                  </TH>
                );
              })}
              <TH className="px-3 py-1.5 text-center text-[11px] font-bold uppercase text-slate-400">
                Últimos 5
              </TH>
            </tr>
          </THead>
          <TBody className="divide-slate-800">
            {sortedPlayers.map((player) => {
              const rank = player.currentRank;
              return (
                <tr ref={player.playerId === highlightedPlayerId ? selectedRow : undefined} className={cn("transition-colors hover:bg-slate-800/75", player.playerId === highlightedPlayerId && "bg-emerald-950/60")} key={player.playerId}>
                  <TD className="px-3 py-2.5">
                    <span
                      className={cn(
                        "inline-flex min-w-12 justify-center rounded-full border px-2.5 py-1.5 text-sm font-black",
                        PODIUM_RANK_STYLES[rank] ?? "border-slate-700 bg-slate-800 text-slate-200"
                      )}
                    >
                      #{rank}
                    </span>
                  </TD>
                  <TD className="px-3 py-2.5">
                    {player.photoPath === null ? (
                      <div className="flex items-center gap-3">
                        <PlayerAvatar hasPhoto={false} name={player.playerName} size="sm" />
                        <div className="min-w-0 break-words font-semibold">
                          <span>{player.playerName}</span>
                          <PlayerActivity player={player} />
                        </div>
                      </div>
                    ) : (
                      <>
                        <PlayerPhotoModalTrigger avatarSize="sm" showPhotoLabel photoUpdatedAt={player.photoUpdatedAt} playerId={player.playerId} playerName={player.playerName} />
                        <PlayerActivity player={player} />
                      </>
                    )}
                    {profileLink(player)}
                    {player.playerId === highlightedPlayerId ? selectionNote : null}
                  </TD>
                  <TD className="px-3 py-2.5 text-base font-semibold text-emerald-300">
                    {formatRendimiento(player.currentRating)}
                  </TD>
                  <TD className="px-3 py-2.5 text-base font-medium text-slate-300">{player.matchesPlayed}</TD>
                  <TD className="px-3 py-2.5 text-base font-medium text-slate-300">{player.wins}</TD>
                  <TD className="px-3 py-2.5 text-base font-medium text-slate-300">{player.draws}</TD>
                  <TD className="px-3 py-2.5 text-base font-medium text-slate-300">{player.losses}</TD>
                  <TD className="px-3 py-2.5 text-base font-semibold text-amber-200">{player.mvpCount ?? 0}</TD>
                  <TD className="px-3 py-2.5">
                    <RecentResults className="justify-center" results={player.recentResults} />
                  </TD>
                </tr>
              );
            })}

            {!sortedPlayers.length && !isError ? (
              <tr>
                <TD className="px-3 py-6 text-sm text-slate-400" colSpan={9}>
                  {emptyMessage}
                </TD>
              </tr>
            ) : null}
          </TBody>
        </Table>
      </div>
    </Card>
  );
  return (
    <>
      {toolbar ? <RankingActionsRow {...toolbar} currentSeason={season} matchCount={data ? data.matchCount : initialMatchCount} /> : null}
      {table}
    </>
  );
}
