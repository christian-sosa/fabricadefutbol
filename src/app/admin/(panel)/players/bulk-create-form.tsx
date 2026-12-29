"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { analyzePlayerNameList, MAX_PLAYER_LIST_SIZE } from "@/lib/domain/player-name-list";
import type { MatchModality } from "@/types/domain";
import { previewRosterImport, type RosterEntry } from "./roster-import";
import { bulkCreatePlayersAction } from "./actions";

function previewList(input: string, players: RosterEntry[], canArchive: boolean) {
  if (!input.trim()) return { message: "", invalid: false };
  try {
    const { names, repeated } = analyzePlayerNameList(input);
    const { activeCount, newNames, retiredNames } = previewRosterImport(names, players);
    const added = newNames.length;
    let notice;
    if (retiredNames.length) {
      const who = retiredNames.join(", ") + (retiredNames.length === 1 ? " está" : " están") + " fuera del plantel.";
      notice = canArchive
        ? who + (added ? " Primero guardá los nuevos. Después recuperá las fichas desde Archivados." : " Podés recuperar las fichas desde Archivados.")
        : who + " Se conserva el historial y no se volverán a cargar esas fichas.";
    }
    if (!added) return { message: "Todos esos jugadores ya están en el grupo. Agregá un nombre nuevo.", invalid: true, notice };
    const registered = names.length - added;
    const counts = [added === 1 ? "1 jugador nuevo" : `${added} jugadores nuevos`];
    if (repeated) counts.push(repeated === 1 ? "1 repetido" : `${repeated} repetidos`);
    if (registered) counts.push(registered === 1 ? "1 ya registrado" : `${registered} ya registrados`);
    const total = activeCount + added;
    counts.push(total === 1 ? "1 activo al guardar" : total + " activos al guardar");
    return { message: counts.join(" · "), invalid: false, notice };
  } catch (error) {
    return { message: error instanceof Error ? error.message : "Revisá los nombres de la lista.", invalid: true };
  }
}

export function BulkCreatePlayersForm({ organizationId, players, canArchive, modality }: {
  organizationId: string;
  players: RosterEntry[];
  canArchive: boolean;
  modality?: MatchModality;
}) {
  const [state, action, pending] = useActionState(bulkCreatePlayersAction, { error: null });
  const [names, setNames] = useState("");
  const [edited, setEdited] = useState(false);
  const preview = previewList(names, players, canArchive);
  const error = !edited && !pending ? state.error : null;

  return (
    <form action={action} aria-busy={pending} className="mt-4 space-y-3" onSubmit={() => setEdited(false)}>
      <input name="organizationId" type="hidden" value={organizationId} />
      {modality ? <input name="modality" type="hidden" value={modality} /> : null}
      <label className="block text-sm font-semibold" htmlFor="player-names">Nombres de jugadores, uno por línea</label>
      <Textarea
        aria-describedby={`player-names-help player-names-preview${error ? " player-names-error" : ""}`}
        aria-invalid={preview.invalid || Boolean(error)}
        className="block resize-y"
        id="player-names"
        name="names"
        onChange={(event) => { setNames(event.target.value); setEdited(true); }}
        placeholder={"1. Juan Pérez\n2. Nico López\n3. Diego Ruiz"}
        readOnly={pending}
        required
        rows={5}
        value={names}
      />
      <p id="player-names-preview" role="status" aria-label="Vista previa de la lista"
        className={`text-sm font-semibold ${preview.invalid ? "text-amber-200" : "text-emerald-300"}`}>
        {preview.message}
      </p>
      {preview.notice ? <p className="text-sm text-amber-200">{preview.notice}</p> : null}
      <p className="text-sm text-slate-300" id="player-names-help">
        Se omiten los repetidos y los que ya están en el grupo. El cupo estándar es de 30 jugadores activos.
      </p>
      <p className="text-xs text-slate-400">Hasta {MAX_PLAYER_LIST_SIZE} nombres por tanda, según el cupo disponible.</p>
      {error ? <p className="text-sm font-semibold text-amber-200" id="player-names-error" role="alert">{error}</p> : null}
      <Button className="w-full sm:w-auto" disabled={pending || !names.trim() || preview.invalid} type="submit">
        {pending ? "Cargando jugadores…" : "Cargar lista de jugadores"}
      </Button>
    </form>
  );
}
