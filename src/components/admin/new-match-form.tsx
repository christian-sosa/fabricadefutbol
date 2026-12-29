"use client";

import { type ReactNode, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createMatchFormAction } from "@/app/admin/(panel)/form-actions";
import { ActionForm } from "@/components/ui/action-form";
import { ManualTeamBuilder } from "@/components/admin/manual-team-builder";
import { distributeManualTeams, type ManualParticipant } from "@/lib/domain/manual-teams";
import { MatchDateTimeFields } from "@/components/admin/match-date-time-fields";
import { MatchVenueSelect, type MatchVenueOption } from "@/components/admin/match-venue-select";
import { Button } from "@/components/ui/button";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { Input } from "@/components/ui/input";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { Select } from "@/components/ui/select";
import { MATCH_MODALITIES, MATCH_MODALITY_LABELS, TEAM_SIZE_BY_MODALITY } from "@/lib/constants";
import { PLAYER_POSITION_OPTIONS, supportsPositionBalancing } from "@/lib/domain/player-positions";
import { withOrgQuery } from "@/lib/org";
import {
  calculateEffectiveSkillScore,
  calculateGuestSkillScore,
  formatGuestSkillLevelLabel,
  formatRatingTrendBadgeLabel,
  formatRatingTrendLabel,
  formatSkillLevelLabel,
  GUEST_SKILL_LEVEL_HELP_TEXT,
  GUEST_SKILL_LEVEL_OPTIONS,
  parseGuestSkillLevelValue
} from "@/lib/domain/skill-level";
import { cn } from "@/lib/utils";
import type { MatchModality, PlayerPosition, SubstituteAssignment, TeamSide } from "@/types/domain";

type SelectablePlayer = {
  id: string;
  full_name: string;
  current_rating: number;
  initial_rank: number;
  skill_level: number;
  display_order?: number;
  photo_path?: string | null;
  photo_updated_at?: string | null;
  preferred_position?: PlayerPosition | null;
  secondary_position?: PlayerPosition | null;
};

const NewMatchPlayerRow = memo(function NewMatchPlayerRow({
  player,
  selected,
  goalkeeperSelected,
  goalkeeperDisabled,
  visible,
  showPositions,
  onSelectionChange,
  onGoalkeeperChange
}: {
  player: SelectablePlayer;
  selected: boolean;
  goalkeeperSelected: boolean;
  goalkeeperDisabled: boolean;
  visible: boolean;
  showPositions: boolean;
  onSelectionChange: (playerId: string, checked: boolean) => void;
  onGoalkeeperChange: (playerId: string, checked: boolean) => void;
}) {
  const ratingTrendLabel = formatRatingTrendLabel(player.current_rating);
  const shouldShowRatingTrend = ratingTrendLabel !== "Parejo";

  return (
    <div
      className={cn(
        "grid grid-cols-2 items-center gap-x-1.5 gap-y-1 rounded-lg border px-2 py-1.5 text-sm transition min-[360px]:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-3",
        selected ? "border-emerald-500/60 bg-emerald-500/5" : "border-slate-800 bg-slate-950 hover:border-slate-600",
        !visible && "hidden"
      )}
      hidden={!visible}
    >
      <label className="contents cursor-pointer">
        <span className="col-span-2 flex min-h-11 min-w-0 items-center gap-2 min-[360px]:col-span-1">
          <PlayerAvatar name={player.full_name} playerId={player.id} hasPhoto={Boolean(player.photo_path)} photoUpdatedAt={player.photo_updated_at} size="sm" />
          <span className="min-w-0">
            <span className="block break-words font-semibold text-slate-100 [overflow-wrap:anywhere]">{player.full_name}</span>
            <span className="mt-0.5 flex flex-wrap gap-1.5">
              <span className="text-[11px] text-slate-300 [overflow-wrap:anywhere]">
                {formatSkillLevelLabel(player.skill_level)}
              </span>
              {shouldShowRatingTrend ? (
                <span
                  className={cn(
                    "rounded border px-2 py-0.5 text-[11px] font-semibold",
                    ratingTrendLabel === "Viene bien"
                      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                      : "border-amber-400/40 bg-amber-500/10 text-amber-200"
                  )}
                >
                  {formatRatingTrendBadgeLabel(player.current_rating)}
                </span>
              ) : null}
            </span>
            {showPositions ? (
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-emerald-200">
                <span>{player.preferred_position ? `Preferida: ${PLAYER_POSITION_OPTIONS.find((position) => position.value === player.preferred_position)?.label}` : "Sin posición guardada"}</span>
                {player.secondary_position ? <span className="text-slate-400">Secundaria: {PLAYER_POSITION_OPTIONS.find((position) => position.value === player.secondary_position)?.label}</span> : null}
              </span>
            ) : null}
          </span>
        </span>
        <span className={cn("flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-1 text-[11px] font-semibold min-[360px]:flex-col xl:flex-row xl:px-2",
          selected ? "bg-emerald-400/15 text-emerald-200" : "bg-slate-800 text-slate-300")}>
          <input
            checked={selected}
            aria-label={`Juega ${player.full_name}`}
            className="h-4 w-4 scroll-mb-40 scroll-mt-28 cursor-pointer accent-emerald-400"
            name="playerIds"
            onChange={(event) => onSelectionChange(player.id, event.target.checked)}
            type="checkbox"
            value={player.id}
          />
          Juega
        </span>
      </label>
      <label className={cn("flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-md px-1 text-[11px] font-semibold text-cyan-200 min-[360px]:flex-col xl:flex-row xl:px-2",
        goalkeeperSelected ? "bg-cyan-500/15" : "bg-slate-800/70", goalkeeperDisabled && "cursor-not-allowed opacity-50")}>
        <input
          checked={goalkeeperSelected}
          aria-label={`Arquero ${player.full_name}`}
          className="h-4 w-4 scroll-mb-40 scroll-mt-28 cursor-pointer accent-cyan-400 disabled:cursor-not-allowed"
          disabled={goalkeeperDisabled}
          name="goalkeeperPlayerIds"
          onChange={(event) => onGoalkeeperChange(player.id, event.target.checked)}
          type="checkbox"
          value={player.id}
        />
        Arquero
      </label>
    </div>
  );
});

type GuestRow = {
  key: number;
  name: string;
  rating: string;
};

function MatchFields({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return <fieldset disabled={pending} className="min-w-0 space-y-4">{children}</fieldset>;
}

function MatchCreationActions({ manual, onToggle, canSubmit, statusId, sectionId, onCancel }: {
  manual: boolean;
  onToggle: () => void;
  canSubmit: boolean;
  statusId: string;
  sectionId: string;
  onCancel?: () => void;
}) {
  const { pending } = useFormStatus();
  const submitLabel = manual ? "Crear partido con equipos manuales" : "Crear partido y generar equipos";
  return (
    <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex [&>button]:gap-1">
      <FormSubmitButton
        aria-describedby={statusId}
        aria-label={pending ? undefined : submitLabel}
        className="px-1 text-xs min-[360px]:text-sm sm:px-4"
        disabled={!canSubmit}
        pendingLabel={manual ? "Creando partido…" : "Generando equipos…"}
      >
        <span className="sm:hidden">{manual ? "Crear partido" : "Generar equipos"}</span>
        <span className="hidden sm:inline">{submitLabel}</span>
      </FormSubmitButton>
      {onCancel ? (
        <Button className="px-2 sm:px-4" disabled={pending} onClick={onCancel} variant="secondary">Cancelar cambio</Button>
      ) : (
        <Button
          aria-controls={manual ? sectionId : undefined}
          aria-expanded={manual}
          className="px-1 text-xs min-[360px]:text-sm sm:px-4"
          disabled={pending}
          onClick={onToggle}
          type="button"
          variant="secondary"
        >
          {manual ? "Volver a automático" : "Armar a mano"}
        </Button>
      )}
    </div>
  );
}

// Mapa derivado del unico source of truth en `@/lib/constants` para evitar
// tener dos tablas de modalidades que se desincronicen en el futuro.
const EXPECTED_PLAYERS: Record<MatchModality, number> = Object.fromEntries(
  Object.entries(TEAM_SIZE_BY_MODALITY).map(([modality, teamSize]) => [modality, teamSize * 2])
) as Record<MatchModality, number>;

export type NewMatchDefaults = {
  modality: MatchModality;
  venueId?: string;
  scheduledTime?: string;
  playerIds: string[];
  goalkeeperPlayerIds: string[];
  guests: Array<{ name: string; rating: number }>;
  substituteAssignments?: SubstituteAssignment[];
};

export function NewMatchForm({
  requestId,
  defaultScheduledDate,
  organizationId,
  players,
  venues = [],
  initialValues,
  defaultModality = "6v6",
  error
}: {
  requestId?: string;
  defaultScheduledDate: string;
  organizationId: string;
  players: SelectablePlayer[];
  venues?: MatchVenueOption[];
  defaultModality?: MatchModality;
  initialValues?: NewMatchDefaults;
  error?: string;
}) {
  const router = useRouter();
  const refreshOnReturn = useRef(false);
  const refreshAfterEditing = useCallback(() => { refreshOnReturn.current = true; }, []);
  useEffect(() => {
    const refreshAfterFocus = () => {
      if (!refreshOnReturn.current) return;
      refreshOnReturn.current = false;
      router.refresh();
    };
    window.addEventListener("focus", refreshAfterFocus);
    return () => window.removeEventListener("focus", refreshAfterFocus);
  }, [router]);

  const [draftRequestId] = useState(() => requestId ?? crypto.randomUUID());
  const [modality, setModality] = useState<MatchModality>(initialValues?.modality ?? defaultModality);
  const [selectedPlayers, setSelectedPlayers] = useState<Record<string, boolean>>(() => Object.fromEntries((initialValues?.playerIds ?? []).map((id) => [id, true])));
  const [goalkeeperPlayers, setGoalkeeperPlayers] = useState<Record<string, boolean>>(() => Object.fromEntries((initialValues?.goalkeeperPlayerIds ?? []).map((id) => [id, true])));
  const [guestRows, setGuestRows] = useState<GuestRow[]>(() => (initialValues?.guests ?? []).map((guest, index) => ({ key: index + 1, name: guest.name, rating: String(guest.rating) })));
  const [showManualBuilder, setShowManualBuilder] = useState(false);
  const manualHeading = useRef<HTMLHeadingElement>(null);
  const [teamALabel, setTeamALabel] = useState("");
  const [teamBLabel, setTeamBLabel] = useState("");
  const [manualDraft, setManualDraft] = useState<{ order: string[]; picks: Record<string, TeamSide> }>({ order: [], picks: {} });
  const [swapId, setSwapId] = useState<string | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const actionBar = useRef<HTMLDivElement>(null);
  const [substituteAssignments, setSubstituteAssignments] = useState<Record<string, TeamSide | null>>(
    () => Object.fromEntries((initialValues?.substituteAssignments ?? []).map((assignment) => [assignment.participantId, assignment.team]))
  );
  const [incompleteGuestKey, setIncompleteGuestKey] = useState<number | null>(null);
  const [playerSearch, setPlayerSearch] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const formId = useId();
  useEffect(() => {
    if (!showManualBuilder) return;
    manualHeading.current?.focus({ preventScroll: true });
    manualHeading.current?.scrollIntoView?.({ block: "start" });
  }, [showManualBuilder]);
  const normalizedSearch = playerSearch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").trim();
  const searchablePlayers = useMemo(() => players.map((player) => ({
    id: player.id,
    name: player.full_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es")
  })), [players]);
  const visiblePlayerIds = useMemo(() => new Set(searchablePlayers.filter((player) =>
    (!onlySelected || selectedPlayers[player.id]) && player.name.includes(normalizedSearch)
  ).map((player) => player.id)), [searchablePlayers, onlySelected, selectedPlayers, normalizedSearch]);

  const expected = EXPECTED_PLAYERS[modality];
  const teamSize = expected / 2;
  const supportsSubstitutes = ["9v9", "10v10", "11v11"].includes(modality);

  const selectedRosterPlayers = useMemo(
    () => players.filter((player) => Boolean(selectedPlayers[player.id])),
    [players, selectedPlayers]
  );

  const selectedCount = selectedRosterPlayers.length;

  const validGuests = useMemo(
    () =>
      guestRows
        .map((guest) => {
          const name = guest.name.trim();
          const skillLevel = parseGuestSkillLevelValue(guest.rating.trim());
          if (!name || skillLevel === null) return null;
          return {
            key: String(guest.key),
            name,
            rating: skillLevel
          };
        })
        .filter((guest): guest is NonNullable<typeof guest> => guest !== null),
    [guestRows]
  );

  const validGuestCount = validGuests.length;
  const totalCurrent = selectedCount + validGuestCount;
  const activeSubstituteAssignments = useMemo<SubstituteAssignment[]>(() => {
    if (!supportsSubstitutes) return [];
    const participantIds = new Set([
      ...selectedRosterPlayers.map((player) => `player:${player.id}`),
      ...validGuests.map((guest) => `guest:${guest.key}`)
    ]);
    return Object.entries(substituteAssignments)
      .filter(([participantId]) => participantIds.has(participantId))
      .map(([participantId, team]) => ({ participantId, team }));
  }, [supportsSubstitutes, selectedRosterPlayers, validGuests, substituteAssignments]);
  const substituteIds = useMemo(
    () => new Set(activeSubstituteAssignments.map((assignment) => assignment.participantId)),
    [activeSubstituteAssignments]
  );
  const starterCount = totalCurrent - substituteIds.size;
  const showSubstitutePicker = supportsSubstitutes && (totalCurrent > expected || substituteIds.size > 0);

  const selectedGoalkeeperIds = useMemo(() => selectedRosterPlayers
    .filter(player => goalkeeperPlayers[player.id] && !substituteIds.has(`player:${player.id}`))
    .map(player => player.id), [selectedRosterPlayers, goalkeeperPlayers, substituteIds]);

  const showPositions = supportsPositionBalancing(modality);
  const starterGoalkeeperCount = selectedGoalkeeperIds.length;
  const positionSummaryPlayers = selectedRosterPlayers.filter((player) =>
    !substituteIds.has(`player:${player.id}`) && !selectedGoalkeeperIds.includes(player.id)
  );
  const startersWithoutPosition = positionSummaryPlayers.filter((player) => !player.preferred_position).length
    + validGuests.filter((guest) => !substituteIds.has(`guest:${guest.key}`)).length;

  const manualParticipants = useMemo<ManualParticipant[]>(() => {
    if (!showManualBuilder) return [];
    const starters = selectedRosterPlayers.filter(player => !substituteIds.has(`player:${player.id}`));
    const registered = starters.map(player => ({
      participantId: `player:${player.id}`,
      fullName: player.full_name,
      goalkeeper: selectedGoalkeeperIds.includes(player.id),
      level: formatSkillLevelLabel(player.skill_level),
      trend: formatRatingTrendLabel(player.current_rating) === "Parejo" ? undefined : formatRatingTrendBadgeLabel(player.current_rating),
      score: calculateEffectiveSkillScore({ skillLevel: player.skill_level, currentRating: player.current_rating })
    }));
    const guests = validGuests.filter(guest => !substituteIds.has(`guest:${guest.key}`)).map(guest => ({
      participantId: `guest:${guest.key}`,
      fullName: guest.name,
      goalkeeper: false,
      guest: true,
      level: formatGuestSkillLevelLabel(guest.rating),
      score: calculateGuestSkillScore(guest.rating)
    }));
    // Keep both columns in place on exchange, including the focused button.
    const order = new Map(manualDraft.order.map((id, i) => [id, i]));
    return [...registered, ...guests].sort((a, b) => Number(b.goalkeeper) - Number(a.goalkeeper)
      || (order.get(a.participantId) ?? Infinity) - (order.get(b.participantId) ?? Infinity));
  }, [selectedRosterPlayers, validGuests, substituteIds, selectedGoalkeeperIds, showManualBuilder, manualDraft.order]);

  const teams = useMemo(() => distributeManualTeams(manualParticipants, manualDraft.picks), [manualDraft.picks, manualParticipants]);
  // Record the full lineup before any replacements, even if nobody was swapped yet.
  // Keep those assignments while a player is missing or the substitutes are being picked.
  useEffect(() => {
    if (manualParticipants.length !== expected || selectedGoalkeeperIds.length === 1) return;
    if (manualParticipants.every(p => manualDraft.picks[p.participantId] === teams.sides[p.participantId])) return;
    setManualDraft({ order: manualParticipants.map(p => p.participantId), picks: teams.sides });
  }, [expected, manualDraft.picks, manualParticipants, selectedGoalkeeperIds.length, teams.sides]);
  const selectedForSwap = manualParticipants.find(p => p.participantId === swapId);
  const manualAssignmentsPayload = JSON.stringify(manualParticipants.map(({ participantId }) => ({
    participantId, team: teams.sides[participantId]
  })));

  function choosePlayer(player: ManualParticipant) {
    const id = player.participantId;
    if (!selectedForSwap || teams.sides[id] === teams.sides[selectedForSwap.participantId]) {
      setSwapId(id === swapId ? null : id);
      return;
    }
    if (player.goalkeeper !== selectedForSwap.goalkeeper) return;
    const other = selectedForSwap.participantId;
    setManualDraft({
      order: manualParticipants.map(p => p.participantId === id ? other : p.participantId === other ? id : p.participantId),
      picks: { ...teams.sides, [other]: teams.sides[id], [id]: teams.sides[other] }
    });
    setSwapId(null);
  }

  const goalkeepersReady = selectedGoalkeeperIds.length === 0 || selectedGoalkeeperIds.length === 2;
  const rosterComplete = starterCount === expected;
  const rosterStatus = (starterCount < expected
    ? `${expected - starterCount === 1 ? "Falta 1 convocado" : `Faltan ${expected - starterCount} convocados`} para completar ${expected}${supportsSubstitutes ? " titulares" : ""}.`
    : starterCount > expected
      ? `${starterCount - expected === 1 ? "Sobra 1 convocado" : `Sobran ${starterCount - expected} convocados`}. ${supportsSubstitutes ? "Marcá suplentes o quitá jugadores." : "Quitá jugadores o cambiá la modalidad."}`
      : `Convocatoria completa: ${starterCount} de ${expected}${supportsSubstitutes ? " titulares" : ""}.`)
    + (substituteIds.size ? ` Más ${substituteIds.size} ${substituteIds.size === 1 ? "suplente" : "suplentes"}.` : "");
  const canSubmitManual = rosterComplete && goalkeepersReady && !selectedForSwap
    && teams.count.A === teamSize && teams.count.B === teamSize;

  const available = [...visiblePlayerIds].filter(id => !selectedPlayers[id]);
  const canSelectVisible = available.length > 0 && available.length <= expected - starterCount;
  const canClearRoster = !normalizedSearch && !guestRows.length && selectedCount === expected && players.length === expected;
  function clearRoster() {
    setSelectedPlayers({});
    setGoalkeeperPlayers({});
    setSubstituteAssignments({});
    setManualDraft({ order: [], picks: {} });
    setSwapId(null);
    setOnlySelected(false);
    searchRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }

  function selectVisible() {
    if (!canSelectVisible) return;
    setSelectedPlayers(current => ({ ...current, ...Object.fromEntries(available.map(id => [id, true])) }));
    setPlayerSearch("");
    searchRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }

  const addGuest = () => {
    const key = Date.now() + guestRows.length;
    setGuestRows((current) => [
      ...current,
      {
        key,
        name: "",
        rating: ""
      }
    ]);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(`[data-guest-key="${key}"] [data-guest-field="name"]`);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView?.({ block: "nearest" });
    });
  };

  const updateParticipantRole = useCallback((participantId: string, value: string) => {
    setSubstituteAssignments((current) => {
      const next = { ...current };
      if (value === "starter") delete next[participantId];
      else next[participantId] = value === "A" || value === "B" ? value : null;
      return next;
    });
  }, []);

  const removeGuest = (guestKey: number) => {
    setGuestRows((current) => current.filter((guest) => guest.key !== guestKey));
    updateParticipantRole(`guest:${guestKey}`, "starter");
  };

  const updateGuest = (guestKey: number, field: "name" | "rating", value: string) => {
    setGuestRows((current) =>
      current.map((guest) => (guest.key === guestKey ? { ...guest, [field]: value } : guest))
    );
  };

  const togglePlayerSelection = useCallback((playerId: string, checked: boolean) => {
    setSelectedPlayers((current) => ({
      ...current,
      [playerId]: checked
    }));

    if (!checked) {
      updateParticipantRole(`player:${playerId}`, "starter");
      setGoalkeeperPlayers((current) => {
        if (!current[playerId]) return current;
        const next = { ...current };
        delete next[playerId];
        return next;
      });
    }
  }, [updateParticipantRole]);

  const toggleGoalkeeperSelection = useCallback((playerId: string, checked: boolean) => {
    if (checked && selectedGoalkeeperIds.length >= 2) return;
    if (checked) togglePlayerSelection(playerId, true);
    setGoalkeeperPlayers(Object.fromEntries([
      ...selectedGoalkeeperIds.filter(id => id !== playerId).map(id => [id, true]),
      [playerId, checked]
    ]));
  }, [selectedGoalkeeperIds, togglePlayerSelection]);

  return (
    <ActionForm action={createMatchFormAction} className="mt-4 space-y-4 [&_:focus]:scroll-mb-36 [&_:focus]:scroll-mt-24" onFocusCapture={(event) => {
      const bar = actionBar.current;
      const target = event.target;
      // El foco del puntero llega antes de soltar el botón. Moverlo ahí cancela el clic.
      if (!bar || bar.contains(target) || !target.matches(":focus-visible:not(:active)")) return;
      const bounds = target.getBoundingClientRect();
      if (bounds.height && bounds.bottom + 10 > bar.getBoundingClientRect().top) {
        target.scrollIntoView({ block: "center", behavior: "instant" });
      }
    }} onSubmit={(event) => {
      if (selectedForSwap) {
        event.preventDefault();
        return;
      }
      const incompleteGuest = guestRows.find((guest) =>
        (guest.name.trim() || guest.rating.trim()) &&
        (!guest.name.trim() || parseGuestSkillLevelValue(guest.rating) === null)
      );
      if (!incompleteGuest) return;
      event.preventDefault();
      setIncompleteGuestKey(incompleteGuest.key);
      const field = incompleteGuest.name.trim() ? "rating" : "name";
      event.currentTarget.querySelector<HTMLElement>(`[data-guest-key="${incompleteGuest.key}"] [data-guest-field="${field}"]`)?.focus();
    }}>
      <MatchFields>
        <input name="organizationId" type="hidden" value={organizationId} />
        <input name="requestId" type="hidden" value={draftRequestId} />
        <input name="creationMode" type="hidden" value={showManualBuilder ? "manual" : "auto"} />
        {showManualBuilder ? <input name="manualAssignmentsPayload" type="hidden" value={manualAssignmentsPayload} /> : null}
        <input name="substituteAssignmentsPayload" type="hidden" value={JSON.stringify(activeSubstituteAssignments)} />
        <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 lg:grid-cols-4 [&>div]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:scroll-mt-24 [&_input]:scroll-mb-36 max-sm:[&_input]:px-1">
          <MatchDateTimeFields
            dateName="scheduledDate"
            defaultDate={defaultScheduledDate}
            defaultTime={initialValues?.scheduledTime}
            requiredTime
            timeName="scheduledTime"
          />
          <div className="col-span-2 min-[440px]:col-span-1">
            <label className="mb-1 block text-sm font-semibold text-slate-200" htmlFor="modality">
              Modalidad
            </label>
            <Select id="modality" name="modality" onChange={(event) => {
              setModality(event.target.value as MatchModality);
              if (!["9v9", "10v10", "11v11"].includes(event.target.value)) setSubstituteAssignments({});
            }} value={modality}>
              {MATCH_MODALITIES.map((modality) => (
                <option key={modality} value={modality}>
                  {MATCH_MODALITY_LABELS[modality]} ({TEAM_SIZE_BY_MODALITY[modality] * 2} jugadores)
                </option>
              ))}
            </Select>
          </div>
          <div className="col-span-2 min-[440px]:col-span-1">
            <MatchVenueSelect defaultVenueId={initialValues?.venueId} venues={venues} />
            <Link className="inline-flex min-h-11 items-center text-xs font-semibold text-emerald-300 hover:underline"
              href={withOrgQuery("/admin/venues", organizationId)} onClick={refreshAfterEditing}
              onAuxClick={(event) => { if (event.button === 1) refreshAfterEditing(); }} rel="noopener noreferrer" target="_blank">
              Administrar canchas (otra pestaña)
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-2 sm:p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-white">
              {supportsSubstitutes ? "Titulares" : "Convocados"} <span className="ml-1 text-emerald-300">{starterCount}/{expected}</span>
            </h3>
            <a className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline" href={`#${formId}-guests`}>
              Invitados{guestRows.length ? ` (${validGuestCount})` : ""} ↓
            </a>
          </div>
          <p className="text-xs text-slate-300">
            Tocá el nombre para convocar. Si marcás arqueros, elegí dos.
            {supportsSubstitutes && " Los extras pueden quedar como suplentes."}
          </p>
          {showPositions ? (
            <section aria-labelledby={`${formId}-positions-title`}>
              <details className="mt-2 rounded-lg border border-emerald-400/25 bg-emerald-500/5 px-3">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-emerald-200" id={`${formId}-positions-title`}>Armá equipos con nivel y posiciones</summary>
                <p className="mt-1 text-sm text-slate-300">
                  El armado usa la posición preferida y, si hace falta, la secundaria. Si faltan perfiles, completa con los disponibles. Los arqueros que marques tienen prioridad.
                </p>
                <Link className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 underline underline-offset-4" href={withOrgQuery("/admin/players", organizationId)} target="_blank" rel="noopener noreferrer"
                  onClick={refreshAfterEditing}
                  onAuxClick={(event) => { if (event.button === 1) refreshAfterEditing(); }}>
                  Editar posiciones en Jugadores (otra pestaña)
                </Link>
                {starterCount > 0 ? (
                  <div aria-live="polite" className="mt-2 border-t border-emerald-400/15 pt-3">
                    <p className="text-xs font-semibold text-slate-200">Preferencias de los titulares</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-300">
                      {starterGoalkeeperCount > 0 ? <span className="rounded border border-cyan-400/30 px-2 py-1">Arqueros marcados: {starterGoalkeeperCount}</span> : null}
                      {PLAYER_POSITION_OPTIONS.map((position) => {
                        const count = positionSummaryPlayers.filter((player) => player.preferred_position === position.value).length;
                        return count > 0 ? <span className="rounded border border-slate-700 px-2 py-1" key={position.value}>Preferida · {position.label}: {count}</span> : null;
                      })}
                      {startersWithoutPosition > 0 ? <span className="rounded border border-slate-700 px-2 py-1">Sin posición guardada: {startersWithoutPosition}</span> : null}
                    </div>
                    <p className="mt-2 text-xs text-slate-400">Se muestran las preferidas de los titulares. Para armar los equipos también se consideran las secundarias.</p>
                  </div>
                ) : null}
              </details>
            </section>
          ) : null}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div ref={searchRef} className="flex-1 scroll-mt-24">
              <label className="mb-1 block text-sm font-semibold" htmlFor={`${formId}-player-search`}>Buscar jugador</label>
              <Input
                className="scroll-mt-32"
                id={`${formId}-player-search`}
                onChange={(event) => setPlayerSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (normalizedSearch && visiblePlayerIds.size === 1 && canSelectVisible) selectVisible();
                }}
                placeholder="Nombre del jugador"
                type="search"
                value={playerSearch}
              />
            </div>
            <div aria-label="Filtrar jugadores" className="grid grid-cols-[1fr_auto] gap-2 sm:flex" role="group">
              <Button aria-pressed={!onlySelected} onClick={() => setOnlySelected(false)} type="button" variant={!onlySelected ? "primary" : "secondary"}>Todos</Button>
              <Button aria-pressed={onlySelected} onClick={() => setOnlySelected(true)} type="button" variant={onlySelected ? "primary" : "secondary"}>Convocados ({selectedCount})</Button>
            </div>
          </div>
          {canClearRoster && (
            <button className="min-h-11 text-sm font-semibold text-emerald-300 hover:underline" onClick={clearRoster} type="button">
              Quitar a todos
            </button>
          )}
          {canSelectVisible && (
            <button className="min-h-11 text-sm font-semibold text-emerald-300 hover:underline" onClick={selectVisible} type="button">
              {available.length === 1 ? "Convocar al jugador" : `Convocar a los ${available.length}`}
            </button>
          )}
          <p aria-live="polite" className={visiblePlayerIds.size ? "sr-only" : "mt-2 text-sm text-slate-300"}>
            {visiblePlayerIds.size ? `${visiblePlayerIds.size} jugadores en esta vista` : "No hay jugadores que coincidan con el filtro."}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {players.map((player) => (
              <NewMatchPlayerRow
                goalkeeperDisabled={
                  substituteIds.has(`player:${player.id}`) ||
                  (!goalkeeperPlayers[player.id] && selectedGoalkeeperIds.length >= 2)
                }
                goalkeeperSelected={selectedGoalkeeperIds.includes(player.id)}
                key={player.id}
                onGoalkeeperChange={toggleGoalkeeperSelection}
                onSelectionChange={togglePlayerSelection}
                player={player}
                selected={Boolean(selectedPlayers[player.id])}
                showPositions={showPositions}
                visible={visiblePlayerIds.has(player.id)}
              />
            ))}
          </div>
          {!goalkeepersReady ? (
            <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
              Marcá al segundo arquero o quitá al primero.
            </p>
          ) : null}
          {selectedGoalkeeperIds.length === 2 ? (
            <p className="mt-3 text-xs text-cyan-200">
              Arqueros seleccionados:{" "}
              {selectedRosterPlayers
                .filter((player) => selectedGoalkeeperIds.includes(player.id))
                .map((player) => player.full_name)
                .join(" y ")}
            </p>
          ) : null}
        </div>

        <div className="scroll-mt-24 rounded-xl border border-slate-800 bg-slate-900 p-3" id={`${formId}-guests`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex-1">
              <p className="text-sm font-semibold text-slate-100">Invitados (temporales)</p>
              <p className="text-xs text-slate-400">
                Quedan en el historial de este partido, fuera del plantel.
                {guestRows.length ? ` ${GUEST_SKILL_LEVEL_HELP_TEXT}` : null}
              </p>
            </div>
            <Button onClick={addGuest} type="button" variant="ghost">
              Agregar invitado
            </Button>
          </div>

          {guestRows.length ? (
            <div className="mt-3 space-y-2">
              {guestRows.map((guest, index) => {
                const showGuestError = incompleteGuestKey === guest.key &&
                  Boolean(guest.name.trim() || guest.rating.trim()) &&
                  (!guest.name.trim() || parseGuestSkillLevelValue(guest.rating) === null);
                const guestErrorId = `${formId}-guest-${guest.key}-error`;
                return (
                <div
                  className="grid gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 md:grid-cols-[minmax(180px,1.2fr)_minmax(180px,0.8fr)_auto]"
                  data-guest-key={guest.key}
                  key={guest.key}
                >
                  <input name="guestKeys" type="hidden" value={String(guest.key)} />
                  <Input
                    aria-describedby={showGuestError ? guestErrorId : undefined}
                    aria-invalid={showGuestError && !guest.name.trim() || undefined}
                    aria-label={`Nombre del invitado ${index + 1}`}
                    className="scroll-mb-40 scroll-mt-24"
                    data-guest-field="name"
                    name="guestNames"
                    onChange={(event) => updateGuest(guest.key, "name", event.target.value)}
                    placeholder={`Nombre invitado #${index + 1}`}
                    value={guest.name}
                  />
                  <Select
                    aria-describedby={showGuestError ? guestErrorId : undefined}
                    aria-invalid={showGuestError && parseGuestSkillLevelValue(guest.rating) === null || undefined}
                    aria-label={`Nivel de ${guest.name.trim() || `invitado ${index + 1}`}`}
                    className="scroll-mb-40 scroll-mt-24"
                    data-guest-field="rating"
                    name="guestRatings"
                    onChange={(event) => updateGuest(guest.key, "rating", event.target.value)}
                    value={guest.rating}
                  >
                    <option value="">Nivel del invitado</option>
                    {GUEST_SKILL_LEVEL_OPTIONS.map((level) => (
                      <option key={level} value={level}>
                        {formatGuestSkillLevelLabel(level)}
                      </option>
                    ))}
                  </Select>
                  <Button onClick={() => removeGuest(guest.key)} type="button" variant="danger">
                    Quitar
                  </Button>
                  {showGuestError ? <p className="text-sm text-danger md:col-span-3" id={guestErrorId} role="alert">Completá el nombre y el nivel del invitado {index + 1}, o quitá la fila.</p> : null}
                </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {showSubstitutePicker ? (
          <section aria-labelledby={`${formId}-substitutes-title`} className="rounded-xl border border-amber-500/30 bg-slate-900 p-3">
            <h3 className="text-sm font-semibold text-amber-100" id={`${formId}-substitutes-title`}>Elegí los suplentes</h3>
            <p className="mt-1 text-xs text-slate-300">
              Hay {totalCurrent} convocados para {expected} titulares. Elegí quiénes quedan como suplentes y, si ya lo sabés, su equipo.
            </p>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {selectedRosterPlayers.map((player) => {
                const participantId = `player:${player.id}`;
                return (
                  <div className="grid min-w-0 gap-2 rounded-lg border border-slate-700 bg-slate-950 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)] sm:items-center" key={participantId}>
                    <span className="min-w-0 break-words text-sm font-medium text-slate-100">{player.full_name}</span>
                    <Select
                      aria-label={`Rol de ${player.full_name}`}
                      disabled={Boolean(goalkeeperPlayers[player.id])}
                      onChange={(event) => updateParticipantRole(participantId, event.target.value)}
                      value={substituteIds.has(participantId) ? substituteAssignments[participantId] ?? "substitute" : "starter"}
                    >
                      <option value="starter">Titular</option>
                      <option value="substitute">Suplente · sin equipo</option>
                      <option value="A">Suplente · primer equipo</option>
                      <option value="B">Suplente · segundo equipo</option>
                    </Select>
                  </div>
                );
              })}
              {validGuests.map((guest) => {
                const participantId = `guest:${guest.key}`;
                return (
                  <div className="grid min-w-0 gap-2 rounded-lg border border-slate-700 bg-slate-950 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)] sm:items-center" key={participantId}>
                    <span className="min-w-0 break-words text-sm font-medium text-slate-100">{guest.name} · invitado</span>
                    <Select
                      aria-label={`Rol de ${guest.name}`}
                      onChange={(event) => updateParticipantRole(participantId, event.target.value)}
                      value={substituteIds.has(participantId) ? substituteAssignments[participantId] ?? "substitute" : "starter"}
                    >
                      <option value="starter">Titular</option>
                      <option value="substitute">Suplente · sin equipo</option>
                      <option value="A">Suplente · primer equipo</option>
                      <option value="B">Suplente · segundo equipo</option>
                    </Select>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {showManualBuilder && (
          <ManualTeamBuilder
            id={`${formId}-manual`}
            headingRef={manualHeading}
            participants={manualParticipants}
            teams={teams}
            teamSize={teamSize}
            teamALabel={teamALabel}
            teamBLabel={teamBLabel}
            onNameChange={(side, name) => (side === "A" ? setTeamALabel : setTeamBLabel)(name)}
            selected={selectedForSwap}
            onChoose={choosePlayer}
            onReturn={() => {
              setSwapId(null);
              searchRef.current?.querySelector("input")?.focus({ preventScroll: true });
              searchRef.current?.scrollIntoView?.({ block: "start" });
            }}
          />
        )}

        {error ? <p className="text-sm font-semibold text-danger" role="alert">{error}</p> : null}
      </MatchFields>
      <div ref={actionBar} className="sticky bottom-1 z-20 flex flex-col gap-2 rounded-xl border border-slate-600 bg-slate-950/95 p-2 shadow-lg backdrop-blur sm:bottom-3 sm:p-3 lg:flex-row lg:items-center lg:justify-between [@media(max-height:30rem)]:static">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-semibold text-slate-100 [overflow-wrap:anywhere] sm:text-sm" id={`${formId}-roster-status`} role="status">
            {selectedForSwap
              ? `${selectedForSwap.fullName} · Elegí ${selectedForSwap.goalkeeper ? "al otro arquero" : "a alguien del otro equipo"}.`
              : showManualBuilder && rosterComplete ? `${teamSize} por lado · Al crear se confirman los equipos.` : rosterStatus}
            {!goalkeepersReady ? " Elegiste un arquero: marcá el segundo o desmarcá el actual." : ""}
          </p>
          {!showManualBuilder && !rosterComplete && (
            <div className="h-1 overflow-hidden rounded-full bg-slate-700" aria-hidden="true">
              <div className={cn("h-full rounded-full", starterCount > expected ? "bg-amber-400" : "bg-accent")}
                style={{ width: `${Math.min(100, starterCount / expected * 100)}%` }} />
            </div>
          )}
        </div>
        <MatchCreationActions
          canSubmit={showManualBuilder ? canSubmitManual : rosterComplete && goalkeepersReady}
          manual={showManualBuilder}
          onCancel={selectedForSwap ? () => setSwapId(null) : undefined}
          onToggle={() => { setSwapId(null); setShowManualBuilder(current => !current); }}
          sectionId={`${formId}-manual`}
          statusId={`${formId}-roster-status`}
        />
      </div>
    </ActionForm>
  );
}
