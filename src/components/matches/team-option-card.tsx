import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { Input } from "@/components/ui/input";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { PLAYER_POSITION_OPTIONS } from "@/lib/domain/player-positions";
import { balanceToneClassName, buildBalanceSummary } from "@/lib/domain/team-balance-summary";
import type { PlayerPosition } from "@/types/domain";
import {
  formatGuestSkillLevelLabel,
  formatRatingTrendBadgeLabel,
  formatRatingTrendLabel,
  formatSkillLevelLabel
} from "@/lib/domain/skill-level";
import { DEFAULT_TEAM_A_LABEL, DEFAULT_TEAM_B_LABEL, normalizeTeamLabel, TEAM_LABEL_MAX_LENGTH } from "@/lib/team-labels";
import { cn } from "@/lib/utils";

type OptionPlayer = {
  id: string;
  full_name: string;
  photo_path?: string | null;
  photo_updated_at?: string | null;
  current_rating: number;
  skill_level?: number | null;
  is_guest?: boolean;
  preferred_position?: PlayerPosition | null;
  secondary_position?: PlayerPosition | null;
};

export type TeamOptionCardProps = {
  children?: ReactNode;
  optionId: string;
  optionNumber: number;
  teamA: OptionPlayer[];
  teamB: OptionPlayer[];
  ratingDiff: number;
  ratingSumA: number;
  ratingSumB: number;
  teamALabel?: string;
  teamBLabel?: string;
  isConfirmed: boolean;
  hasSavedLineup?: boolean;
  hideLevels?: boolean;
  showPositions?: boolean;
  goalkeeperPlayerIds?: string[];
  confirmAction?: (formData: FormData) => void;
};

export function getOptionBalance(option: TeamOptionCardProps) {
  return buildBalanceSummary({
    ratingDiff: option.ratingDiff,
    ratingSumA: option.ratingSumA,
    ratingSumB: option.ratingSumB,
    teamALabel: option.teamALabel ?? DEFAULT_TEAM_A_LABEL,
    teamBLabel: option.teamBLabel ?? DEFAULT_TEAM_B_LABEL,
    playersPerTeam: Math.max(option.teamA.length, option.teamB.length)
  });
}

function getSortLevel(player: OptionPlayer) {
  const level = Number(player.skill_level);
  return Number.isFinite(level) ? level : Number.MAX_SAFE_INTEGER;
}

function sortTeamPlayers(players: OptionPlayer[], hideLevels: boolean) {
  return [...players].sort((a, b) => {
    if (hideLevels) return a.full_name.localeCompare(b.full_name, "es");
    const levelDiff = getSortLevel(a) - getSortLevel(b);
    if (levelDiff !== 0) return levelDiff;
    const ratingDiff = Number(b.current_rating) - Number(a.current_rating);
    if (ratingDiff !== 0) return ratingDiff;
    return a.full_name.localeCompare(b.full_name);
  });
}

function getLevelLabel(player: OptionPlayer) {
  const level = Number(player.skill_level);
  if (!Number.isFinite(level)) return null;
  return player.is_guest ? formatGuestSkillLevelLabel(level) : formatSkillLevelLabel(level);
}

function PlayerRow({ player, hideLevels, showPositions, isGoalkeeper }: { player: OptionPlayer; hideLevels: boolean; showPositions: boolean; isGoalkeeper: boolean }) {
  const levelLabel = getLevelLabel(player);
  const ratingTrendLabel = formatRatingTrendLabel(player.current_rating);
  const shouldShowRatingTrend = !player.is_guest && ratingTrendLabel !== "Parejo";

  return (
    <li className="flex min-w-0 items-center gap-2 py-2 [overflow-wrap:anywhere]">
      <span className="hidden shrink-0 sm:block">
        <PlayerAvatar hasPhoto={Boolean(player.photo_path)} name={player.full_name} photoUpdatedAt={player.photo_updated_at} playerId={player.is_guest ? undefined : player.id} size="sm" />
      </span>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="min-w-0 text-[13px] font-semibold leading-tight text-slate-100 sm:text-sm">{player.full_name}</span>
          {isGoalkeeper ? (
            <span className="rounded-md border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200">
              <span aria-hidden="true">Arquero</span>
              <span className="sr-only">Arquero elegido para este partido</span>
            </span>
          ) : null}
          {player.is_guest ? (
            <span className="rounded-md border border-cyan-400/50 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-cyan-200">
              Invitado
            </span>
          ) : null}
        </div>
        {showPositions && !isGoalkeeper ? (
          <div className="text-[11px] leading-snug text-emerald-200 sm:text-xs">
            <span>{player.preferred_position ? `Preferida: ${PLAYER_POSITION_OPTIONS.find((position) => position.value === player.preferred_position)?.label}` : "Sin posición guardada"}</span>
            {player.secondary_position ? <span className="block text-slate-400">Secundaria: {PLAYER_POSITION_OPTIONS.find((position) => position.value === player.secondary_position)?.label}</span> : null}
          </div>
        ) : null}
        {!hideLevels && (levelLabel || shouldShowRatingTrend) ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-tight sm:text-xs">
            {levelLabel ? <span className="text-slate-300">{levelLabel}</span> : null}
            {shouldShowRatingTrend ? (
              <span className={cn("font-semibold", ratingTrendLabel === "Viene bien" ? "text-emerald-200" : "text-amber-200")}>
                {formatRatingTrendBadgeLabel(player.current_rating)}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ConfirmationFields({ children, optionId }: { children: ReactNode; optionId: string }) {
  const { pending } = useFormStatus();
  return (
    <fieldset className="min-w-0 space-y-3" disabled={pending} aria-busy={pending}>
      {children}
      <FormSubmitButton aria-describedby={`option-title-${optionId}`} className="w-full sm:w-auto" pendingLabel="Confirmando…">
        Confirmar esta opción
      </FormSubmitButton>
    </fieldset>
  );
}

export function TeamOptionCard(props: TeamOptionCardProps) {
  const { children, optionId, optionNumber, teamA, teamB, isConfirmed, hideLevels = false, showPositions = false, goalkeeperPlayerIds = [], confirmAction } = props;
  const [nameA, setNameA] = useState("");
  const [nameB, setNameB] = useState("");
  const canConfirm = !isConfirmed && Boolean(confirmAction);
  const teamALabel = (canConfirm && normalizeTeamLabel(nameA)) || props.teamALabel || DEFAULT_TEAM_A_LABEL;
  const teamBLabel = (canConfirm && normalizeTeamLabel(nameB)) || props.teamBLabel || DEFAULT_TEAM_B_LABEL;
  const balance = hideLevels || (isConfirmed && props.hasSavedLineup) ? null : getOptionBalance({ ...props, teamALabel, teamBLabel });
  const teams = [
    { side: "A", label: teamALabel, players: teamA },
    { side: "B", label: teamBLabel, players: teamB }
  ];

  const preview = (
    <div className="min-w-0 space-y-3">
      {children}
      <div className={cn("flex flex-wrap items-center gap-2", children && !balance && "sr-only")}>
        <h3 className={children ? "sr-only" : "text-base font-bold text-white"} id={`option-title-${optionId}`}>Opción {optionNumber}</h3>
        {isConfirmed ? <span className="rounded-full border border-emerald-400/50 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
          Confirmada
        </span> : null}
        {balance ? (
          <>
            {!children ? (
              <span className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold", balanceToneClassName[balance.tone])}>{balance.label}</span>
            ) : null}
            <span className="text-xs text-slate-300 [overflow-wrap:anywhere] sm:text-sm">{balance.detail}</span>
          </>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3" id={`option-teams-${optionId}`}>
        {teams.map(({ side, label, players }) => (
          <div className="min-w-0 rounded-xl border border-slate-700 bg-slate-950/50" key={side}>
            <h4 id={`team-${side}-${optionId}`} className="flex items-center gap-1.5 rounded-t-xl border-b border-slate-700 bg-slate-800/70 px-2 py-2 text-sm font-bold text-white sm:px-3 sm:text-base">
              <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
                className={cn("h-4 w-4 shrink-0 sm:h-5 sm:w-5", side === "A" ? "fill-slate-950 text-slate-400" : "fill-slate-100 text-slate-100")}>
                <path d="M8 3 2 6l2 5 3-1v11h10V10l3 1 2-5-6-3a4 4 0 0 1-8 0Z" />
              </svg>
              <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            </h4>
            <ul aria-labelledby={`team-${side}-${optionId}`} className="divide-y divide-slate-800 px-2 sm:px-3">
              {sortTeamPlayers(players, hideLevels).map((player) => (
                <PlayerRow hideLevels={hideLevels} isGoalkeeper={goalkeeperPlayerIds.includes(player.id)} key={player.id} player={player} showPositions={showPositions} />
              ))}
            </ul>
          </div>
        ))}
      </div>

      {showPositions ? <p className="text-xs text-slate-400">Las posiciones indican preferencias.{isConfirmed ? " Los puestos para este partido se ven en la formación." : " Después de confirmar, podés revisar y ajustar los puestos en la cancha."}</p> : null}
    </div>
  );

  if (!canConfirm) return preview;

  return (
    <form action={confirmAction}>
      <ConfirmationFields optionId={optionId}>
        {preview}
        <input name="optionId" type="hidden" value={optionId} />
        <details className="rounded-lg border border-slate-700 px-3 open:pb-3">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-slate-100">Personalizar nombres (opcional)</summary>
          <p className="text-xs text-slate-400">
            Si los dejás vacíos, se publican como {DEFAULT_TEAM_A_LABEL} y {DEFAULT_TEAM_B_LABEL}.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-200">
              Nombre del primer equipo
              <Input maxLength={TEAM_LABEL_MAX_LENGTH} name="teamALabel" placeholder={DEFAULT_TEAM_A_LABEL}
                value={nameA} onChange={(event) => setNameA(event.target.value)} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-200">
              Nombre del segundo equipo
              <Input maxLength={TEAM_LABEL_MAX_LENGTH} name="teamBLabel" placeholder={DEFAULT_TEAM_B_LABEL}
                value={nameB} onChange={(event) => setNameB(event.target.value)} />
            </label>
          </div>
        </details>
      </ConfirmationFields>
    </form>
  );
}
