"use client";

import { type Ref, useId } from "react";

import { Input } from "@/components/ui/input";
import { type distributeManualTeams, type ManualParticipant } from "@/lib/domain/manual-teams";
import { balanceToneClassName, buildBalanceSummary } from "@/lib/domain/team-balance-summary";
import { DEFAULT_TEAM_A_LABEL, DEFAULT_TEAM_B_LABEL, TEAM_LABEL_MAX_LENGTH } from "@/lib/team-labels";
import { cn } from "@/lib/utils";
import type { TeamSide } from "@/types/domain";

type Props = {
  id: string;
  headingRef: Ref<HTMLHeadingElement>;
  participants: ManualParticipant[];
  teams: ReturnType<typeof distributeManualTeams>;
  teamSize: number;
  teamALabel: string;
  teamBLabel: string;
  onNameChange: (side: TeamSide, value: string) => void;
  selected?: ManualParticipant;
  onChoose: (participant: ManualParticipant) => void;
  onReturn: () => void;
};

export function ManualTeamBuilder({ id, headingRef, participants, teams, teamSize, teamALabel, teamBLabel,
  onNameChange, selected, onChoose, onReturn }: Props) {
  const hintId = useId();
  const { count, scores, sides } = teams;
  const names = { A: teamALabel.trim() || DEFAULT_TEAM_A_LABEL, B: teamBLabel.trim() || DEFAULT_TEAM_B_LABEL };
  const complete = count.A === teamSize && count.B === teamSize;
  const balance = buildBalanceSummary({
    ratingDiff: Math.abs(scores.A - scores.B), ratingSumA: scores.A, ratingSumB: scores.B,
    teamALabel: names.A, teamBLabel: names.B, playersPerTeam: teamSize
  });

  return (
    <section aria-labelledby={`${id}-title`} id={id} className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-2 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="scroll-mt-24 text-base font-bold text-white" id={`${id}-title`} ref={headingRef} tabIndex={-1}>Armado manual de equipos</h3>
        <button className="min-h-11 text-sm font-semibold text-emerald-300 hover:underline" onClick={onReturn} type="button">Editar convocatoria</button>
      </div>
      <p className="text-sm text-slate-300" id={hintId}>
        Tocá un jugador de cada equipo para intercambiarlos.{participants.some(p => p.goalkeeper) && " Los arqueros se cambian entre sí."}
      </p>
      {complete ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200 [overflow-wrap:anywhere]" aria-live="polite">
          <span className={cn("rounded-full border px-2.5 py-1 font-semibold", balanceToneClassName[balance.tone])}>{balance.label}</span>
          <span>{balance.detail}</span>
        </div>
      ) : (
        <p className="text-sm text-amber-200">Necesitás {teamSize * 2} titulares para confirmar los equipos.</p>
      )}
      {participants.length > 0 && (
        <div className="grid grid-cols-2 items-start gap-2 sm:gap-4">
          {(["A", "B"] as const).map(side => (
            <div className="min-w-0 space-y-1.5" key={side} role="group" aria-label={`Equipo ${names[side]}`}>
              <div className={cn("flex flex-wrap items-center justify-between gap-x-1 rounded-lg px-2.5 py-2 text-sm font-bold",
                side === "A" ? "border border-slate-600 bg-slate-950 text-white" : "border border-slate-200 bg-slate-100 text-slate-950")}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{names[side]}</span>
                <span className="text-xs tabular-nums">{count[side]}/{teamSize}</span>
              </div>
              {participants.filter(p => sides[p.participantId] === side).map((player, slot) => {
                const chosen = selected?.participantId === player.participantId;
                const opposite = selected && sides[selected.participantId] !== side;
                const incompatible = opposite && player.goalkeeper !== selected.goalkeeper;
                return (
                  <button
                    key={slot}
                    aria-label={`Intercambiar a ${player.fullName}`}
                    aria-pressed={chosen}
                    aria-describedby={`${hintId} ${id}-${side}-${slot}`}
                    className={cn("block min-h-14 w-full scroll-mt-24 scroll-mb-40 rounded-lg border px-2 py-2 text-left [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-emerald-300 sm:px-3",
                      chosen ? "border-emerald-300 bg-emerald-400/20" : "border-slate-700 bg-slate-950 enabled:hover:border-emerald-400",
                      incompatible && "cursor-not-allowed opacity-50", opposite && !incompatible && "border-emerald-500/60")}
                    disabled={incompatible}
                    onClick={() => onChoose(player)}
                    type="button"
                  >
                    <span className="block text-sm font-semibold text-white">{player.fullName}</span>
                    <span className="mt-0.5 block text-xs text-slate-300" id={`${id}-${side}-${slot}`}>
                      {player.goalkeeper && <span className="font-semibold text-cyan-200">Arquero · </span>}
                      {player.guest && <span className="text-cyan-200">Invitado · </span>}
                      {player.level}{player.trend && ` · ${player.trend}`}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-3 pt-1 sm:grid-cols-2">
        {(["A", "B"] as const).map(side => (
          <label key={side} className="min-w-0 text-sm font-semibold text-slate-200">
            {side === "A" ? "Nombre del primer equipo" : "Nombre del segundo equipo"}
            <Input
              className="mt-1 scroll-mt-24 scroll-mb-40"
              maxLength={TEAM_LABEL_MAX_LENGTH}
              name={`team${side}Label`}
              onChange={event => onNameChange(side, event.target.value)}
              placeholder={side === "A" ? DEFAULT_TEAM_A_LABEL : DEFAULT_TEAM_B_LABEL}
              value={side === "A" ? teamALabel : teamBLabel}
            />
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-400">Si dejás los nombres vacíos, se comparten como {DEFAULT_TEAM_A_LABEL} y {DEFAULT_TEAM_B_LABEL}.</p>
    </section>
  );
}
