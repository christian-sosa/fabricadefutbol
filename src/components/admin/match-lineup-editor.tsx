"use client";

import { useMemo, useState } from "react";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  formatGuestSkillLevelLabel,
  GUEST_SKILL_LEVEL_HELP_TEXT,
  GUEST_SKILL_LEVEL_OPTIONS,
  parseGuestSkillLevelValue
} from "@/lib/domain/skill-level";
import type { FormActionResult } from "@/lib/form-action-result";
import { DEFAULT_TEAM_A_LABEL, DEFAULT_TEAM_B_LABEL } from "@/lib/team-labels";
import { formatRendimiento } from "@/lib/utils";
import type { TeamSide } from "@/types/domain";

type ExistingParticipant = {
  participantId: string;
  fullName: string;
  rating: number;
  source: "player" | "guest";
  initialTeam: TeamSide | "OUT";
  isSubstitute?: boolean;
};

type ReplacementPlayerOption = {
  id: string;
  fullName: string;
  rating: number;
};

type ReplacementPlayerDraft = {
  playerId: string;
  team: TeamSide;
};

type GuestDraft = {
  id: number;
  name: string;
  rating: string;
  team: TeamSide;
};

type MatchLineupEditorProps = {
  action: (formData: FormData) => Promise<FormActionResult>;
  existingParticipants: ExistingParticipant[];
  availablePlayers: ReplacementPlayerOption[];
  expectedVersion: number;
  goalkeeperPlayerIds?: string[];
  teamALabel?: string;
  teamBLabel?: string;
};

function isValidGuest(guest: GuestDraft) {
  return guest.name.trim().length > 0 && parseGuestSkillLevelValue(guest.rating) !== null;
}

export function MatchLineupEditor({
  action,
  existingParticipants,
  availablePlayers,
  expectedVersion,
  goalkeeperPlayerIds = [],
  teamALabel = DEFAULT_TEAM_A_LABEL,
  teamBLabel = DEFAULT_TEAM_B_LABEL
}: MatchLineupEditorProps) {
  const [assignments, setAssignments] = useState<Record<string, "A" | "B" | "OUT">>(() => {
    const initial: Record<string, "A" | "B" | "OUT"> = {};
    existingParticipants.forEach((participant) => {
      initial[participant.participantId] = participant.initialTeam;
    });
    return initial;
  });
  const [replacementPlayers, setReplacementPlayers] = useState<ReplacementPlayerDraft[]>([]);
  const [preferredReplacementPlayerId, setPreferredReplacementPlayerId] = useState("");
  const [selectedReplacementTeam, setSelectedReplacementTeam] = useState<TeamSide>("A");
  const [guestSequence, setGuestSequence] = useState(1);
  const [newGuests, setNewGuests] = useState<GuestDraft[]>([]);

  const existingPlayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const participant of existingParticipants) {
      if (participant.source !== "player") continue;
      if (!participant.participantId.startsWith("player:")) continue;
      ids.add(participant.participantId.slice("player:".length));
    }
    return ids;
  }, [existingParticipants]);

  const replacementPlayerIds = useMemo(
    () => new Set(replacementPlayers.map((player) => player.playerId)),
    [replacementPlayers]
  );

  const availableReplacementPlayers = useMemo(
    () =>
      availablePlayers.filter(
        (player) => !existingPlayerIds.has(player.id) && !replacementPlayerIds.has(player.id)
      ),
    [availablePlayers, existingPlayerIds, replacementPlayerIds]
  );

  const selectedReplacementPlayerId = availableReplacementPlayers.some((player) => player.id === preferredReplacementPlayerId)
    ? preferredReplacementPlayerId
    : availableReplacementPlayers[0]?.id ?? "";

  const playersById = useMemo(
    () => new Map(availablePlayers.map((player) => [player.id, player])),
    [availablePlayers]
  );

  const validNewGuests = useMemo(() => newGuests.filter((guest) => isValidGuest(guest)), [newGuests]);
  const goalkeepers = goalkeeperPlayerIds.map((id) => `player:${id}`);
  const keepsBothOnOneSide = goalkeepers.length === 2 && assignments[goalkeepers[0]] !== "OUT" &&
    assignments[goalkeepers[0]] === assignments[goalkeepers[1]];
  const changed = replacementPlayers.length > 0 || validNewGuests.length > 0 ||
    existingParticipants.some(({ participantId, initialTeam }) => assignments[participantId] !== initialTeam);
  const teamACount = useMemo(() => {
    const fromParticipants = existingParticipants.filter(
      (participant) => assignments[participant.participantId] === "A"
    ).length;
    const fromReplacementPlayers = replacementPlayers.filter((player) => player.team === "A").length;
    const fromGuests = validNewGuests.filter((guest) => guest.team === "A").length;
    return fromParticipants + fromReplacementPlayers + fromGuests;
  }, [assignments, existingParticipants, replacementPlayers, validNewGuests]);
  const teamBCount = useMemo(() => {
    const fromParticipants = existingParticipants.filter(
      (participant) => assignments[participant.participantId] === "B"
    ).length;
    const fromReplacementPlayers = replacementPlayers.filter((player) => player.team === "B").length;
    const fromGuests = validNewGuests.filter((guest) => guest.team === "B").length;
    return fromParticipants + fromReplacementPlayers + fromGuests;
  }, [assignments, existingParticipants, replacementPlayers, validNewGuests]);

  const problem = keepsBothOnOneSide ? "Los arqueros deben quedar en equipos distintos."
    : validNewGuests.length < newGuests.length ? "Completá el nombre y el nivel de cada invitado o quitá la fila."
    : !teamACount || !teamBCount ? "Cada equipo necesita al menos un jugador."
    : null;

  const lineupPayload = useMemo(
    () =>
      JSON.stringify({
        assignments: existingParticipants.map((participant) => ({
          participantId: participant.participantId,
          team: assignments[participant.participantId] ?? "OUT"
        })),
        newPlayers: replacementPlayers.map((player) => ({
          playerId: player.playerId,
          team: player.team
        })),
        newGuests: validNewGuests.map((guest) => ({
          name: guest.name.trim(),
          rating: parseGuestSkillLevelValue(guest.rating) ?? 3,
          team: guest.team
        }))
      }),
    [assignments, existingParticipants, replacementPlayers, validNewGuests]
  );

  return (
    <ActionForm action={action} className="mt-4 space-y-4">
      <input name="expectedVersion" type="hidden" value={expectedVersion} />
      <input name="lineupPayload" type="hidden" value={lineupPayload} />

      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <h2 className="text-sm font-semibold text-slate-100">Convocatoria actual</h2>
        {existingParticipants.some((participant) => participant.isSubstitute) ? (
          <p className="mt-2 text-sm text-slate-300">
            Si un suplente queda «Sin equipo», sigue convocado. En el enlace y en WhatsApp figura con el equipo por definir.
          </p>
        ) : null}
        <div className="mt-3 space-y-2">
          {existingParticipants.map((participant) => (
            <div
              className="grid gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2 md:grid-cols-[1fr_170px]"
              key={participant.participantId}
            >
              <div className="min-w-0 break-words text-sm text-slate-200">
                {participant.fullName}
                {participant.isSubstitute ? <span className="ml-2 text-xs text-amber-200">Suplente</span> : null}
                {goalkeepers.includes(participant.participantId) ? <span className="ml-2 text-xs text-cyan-200">Arquero</span> : null}
                <span className="ml-2 text-xs text-slate-400">
                  {participant.source === "guest" ? "Invitado" : `Rendimiento ${formatRendimiento(participant.rating)}`}
                </span>
              </div>
              <Select
                aria-label={`Equipo de ${participant.fullName}`}
                onChange={(event) => {
                  const side = event.target.value as TeamSide | "OUT";
                  const previous = assignments[participant.participantId];
                  if (side === "OUT" && previous !== "OUT") setSelectedReplacementTeam(previous);
                  setAssignments((current) => ({ ...current, [participant.participantId]: side }));
                }}
                value={assignments[participant.participantId] ?? "OUT"}
              >
                <option value="A">{teamALabel}</option>
                <option value="B">{teamBLabel}</option>
                <option value="OUT">{participant.isSubstitute ? "Sin equipo" : "No juega"}</option>
              </Select>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <h2 className="text-sm font-semibold text-slate-100">Sumar a alguien del plantel</h2>
        <div className="mt-3 grid gap-2 md:grid-cols-[1fr_130px_auto]">
          <Select
            aria-label="Jugador de reemplazo"
            disabled={!availableReplacementPlayers.length}
            onChange={(event) => setPreferredReplacementPlayerId(event.target.value)}
            value={selectedReplacementPlayerId}
          >
            {!availableReplacementPlayers.length ? (
              <option value="">No hay jugadores disponibles</option>
            ) : null}
            {availableReplacementPlayers.map((player) => (
              <option key={player.id} value={player.id}>
                {player.fullName} ({formatRendimiento(player.rating)})
              </option>
            ))}
          </Select>
          <Select
            aria-label="Equipo del reemplazo"
            onChange={(event) => setSelectedReplacementTeam(event.target.value as TeamSide)}
            value={selectedReplacementTeam}
          >
            <option value="A">{teamALabel}</option>
            <option value="B">{teamBLabel}</option>
          </Select>
          <Button
            disabled={!selectedReplacementPlayerId}
            onClick={() => {
              if (!selectedReplacementPlayerId) return;
              setReplacementPlayers((current) => [
                ...current,
                { playerId: selectedReplacementPlayerId, team: selectedReplacementTeam }
              ]);
              setPreferredReplacementPlayerId(availableReplacementPlayers.find((player) => player.id !== selectedReplacementPlayerId)?.id ?? "");
            }}
            type="button"
            variant="ghost"
          >
            Agregar
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {replacementPlayers.map((player) => {
            const playerData = playersById.get(player.playerId);
            return (
              <div
                className="grid gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2 md:grid-cols-[1fr_130px_auto]"
                key={player.playerId}
              >
                <div className="text-sm text-slate-200">
                  {playerData?.fullName ?? "Jugador"}
                  <span className="ml-2 text-xs text-slate-400">
                    {playerData ? formatRendimiento(playerData.rating) : "-"}
                  </span>
                </div>
                <Select
                  aria-label={`Equipo de ${playerData?.fullName ?? "Jugador"}`}
                  onChange={(event) =>
                    setReplacementPlayers((current) =>
                      current.map((item) =>
                        item.playerId === player.playerId
                          ? { ...item, team: event.target.value as TeamSide }
                          : item
                      )
                    )
                  }
                  value={player.team}
                >
                  <option value="A">{teamALabel}</option>
                  <option value="B">{teamBLabel}</option>
                </Select>
                <Button
                  onClick={() =>
                    setReplacementPlayers((current) =>
                      current.filter((item) => item.playerId !== player.playerId)
                    )
                  }
                  type="button"
                  variant="danger"
                >
                  Quitar
                </Button>
              </div>
            );
          })}
          {!replacementPlayers.length ? (
            <p className="text-xs text-slate-500">No hay jugadores agregados desde plantilla.</p>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-slate-100">Invitados de reemplazo</p>
            <p className="text-xs text-slate-400">{GUEST_SKILL_LEVEL_HELP_TEXT}</p>
          </div>
          <Button
            onClick={() => {
              setNewGuests((current) => [
                ...current,
                {
                  id: guestSequence,
                  name: "",
                  rating: "",
                  team: selectedReplacementTeam
                }
              ]);
              setGuestSequence((value) => value + 1);
            }}
            type="button"
            variant="ghost"
          >
            Agregar invitado
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {newGuests.map((guest, index) => (
            <div
              className="grid gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2 lg:grid-cols-[minmax(0,1fr)_200px_130px_96px]"
              key={guest.id}
            >
              <Input
                aria-label={`Nombre del invitado ${index + 1}`}
                maxLength={120}
                onChange={(event) =>
                  setNewGuests((current) =>
                    current.map((item) =>
                      item.id === guest.id ? { ...item, name: event.target.value } : item
                    )
                  )
                }
                placeholder="Nombre invitado"
                value={guest.name}
              />
              <Select
                aria-label={`Nivel de ${guest.name.trim() || "invitado"}`}
                onChange={(event) =>
                  setNewGuests((current) =>
                    current.map((item) =>
                      item.id === guest.id ? { ...item, rating: event.target.value } : item
                    )
                  )
                }
                value={guest.rating}
              >
                <option value="">Nivel del invitado</option>
                {GUEST_SKILL_LEVEL_OPTIONS.map((level) => (
                  <option key={level} value={level}>
                    {formatGuestSkillLevelLabel(level)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={`Equipo de ${guest.name.trim() || "invitado"}`}
                onChange={(event) =>
                  setNewGuests((current) =>
                    current.map((item) =>
                      item.id === guest.id ? { ...item, team: event.target.value as TeamSide } : item
                    )
                  )
                }
                value={guest.team}
              >
                <option value="A">{teamALabel}</option>
                <option value="B">{teamBLabel}</option>
              </Select>
              <Button
                onClick={() => setNewGuests((current) => current.filter((item) => item.id !== guest.id))}
                type="button"
                variant="danger"
              >
                Quitar
              </Button>
            </div>
          ))}
          {!newGuests.length ? <p className="text-xs text-slate-500">No hay invitados nuevos.</p> : null}
        </div>
      </div>

      <div className="sticky bottom-3 z-20 rounded-xl border border-slate-600 bg-slate-950/95 p-3 shadow-lg">
        <p className="mb-2 break-words text-sm text-slate-200" role="status">
          {teamALabel} ({teamACount}) · {teamBLabel} ({teamBCount})
          {problem ? <span className="mt-1 block text-amber-200">{problem}</span> : null}
        </p>
        <FormSubmitButton className="w-full sm:w-auto" disabled={!changed || Boolean(problem)} pendingLabel="Actualizando…">
          Guardar convocatoria
        </FormSubmitButton>
      </div>
    </ActionForm>
  );
}
