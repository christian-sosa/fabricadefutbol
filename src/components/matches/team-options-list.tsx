"use client";

import { useId, useState } from "react";

import { getOptionBalance, TeamOptionCard, type TeamOptionCardProps } from "@/components/matches/team-option-card";
import { Button } from "@/components/ui/button";
import { balanceToneClassName } from "@/lib/domain/team-balance-summary";
import { cn } from "@/lib/utils";

type TeamOptionsListProps = {
  options: Array<Omit<TeamOptionCardProps, "hideLevels" | "confirmAction" | "children">>;
  confirmAction?: TeamOptionCardProps["confirmAction"];
};

export function TeamOptionsList({ options, confirmAction }: TeamOptionsListProps) {
  const [hideLevels, setHideLevels] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listId = useId();
  // A regeneration can replace the entire set while keeping this component mounted.
  const selected = options.find((option) => option.isConfirmed)
    ?? options.find((option) => option.optionId === selectedId)
    ?? options[0];

  if (!selected) {
    return <p className="text-sm text-slate-400">No hay opciones generadas para este partido.</p>;
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-400 sm:text-sm" role="status">
          {hideLevels
            ? "Niveles ocultos. Orden por nombre."
            : "Ocultá los niveles antes de compartir una captura."}
        </p>
        <Button
          aria-controls={listId}
          aria-pressed={hideLevels}
          className="shrink-0 px-3 text-xs sm:px-4 sm:text-sm"
          onClick={() => setHideLevels((hidden) => !hidden)}
          variant="secondary"
        >
          {hideLevels ? "Mostrar niveles" : "Ocultar niveles"}
        </Button>
      </div>
      <div id={listId}>
        <TeamOptionCard {...selected} confirmAction={confirmAction} hideLevels={hideLevels}>
          {!selected.isConfirmed && options.length > 1 ? (
            <div role="group" aria-label="Opciones de equipos" className={cn("grid gap-1.5 sm:gap-3", options.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
              {options.map((option) => {
                const active = selected.optionId === option.optionId;
                const balance = hideLevels ? null : getOptionBalance(option);
                const summaryId = `${listId}-balance-${option.optionNumber}`;
                return (
                  <button
                    key={option.optionId}
                    aria-pressed={active}
                    aria-label={`Opción ${option.optionNumber}`}
                    aria-controls={`option-teams-${selected.optionId}`}
                    aria-describedby={balance ? summaryId : undefined}
                    className={cn(
                      "flex min-h-11 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-2 text-xs font-semibold transition disabled:cursor-wait sm:flex-row sm:gap-3 sm:px-3 sm:text-sm",
                      active ? "border-accent bg-accent/10 text-accent ring-1 ring-accent" : "border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500"
                    )}
                    onClick={() => setSelectedId(option.optionId)}
                    type="button"
                  >
                    <span className="inline-flex items-center gap-1">
                      {active ? <svg aria-hidden="true" className="h-3 w-3 sm:h-4 sm:w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" viewBox="0 0 24 24">
                        <path d="m5 12 4 4L19 6" />
                      </svg> : null}
                      Opción {option.optionNumber}
                    </span>
                    {balance ? (
                      <span id={summaryId} className={cn("max-w-full rounded-md border px-1 py-0.5 text-[11px] leading-tight [overflow-wrap:anywhere] sm:px-2 sm:text-xs", balanceToneClassName[balance.tone])}>
                        {balance.label}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </TeamOptionCard>
      </div>
    </div>
  );
}
