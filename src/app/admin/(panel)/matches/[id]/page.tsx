import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  confirmOptionAction,
  deleteMatchAction,
  regenerateOptionsAction,
  updateMatchAction,
  updateMatchTeamLabelsAction
} from "@/app/admin/(panel)/matches/[id]/actions";
import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { MatchDateTimeFields } from "@/components/admin/match-date-time-fields";
import { MatchTeamLabelsShareForm } from "@/components/admin/match-team-labels-share-form";
import { MatchVenueSelect } from "@/components/admin/match-venue-select";
import { TeamOptionsList } from "@/components/matches/team-options-list";
import { MatchFormationEditor } from "@/components/admin/match-formation-editor";
import { saveMatchFormationAction } from "@/app/admin/(panel)/matches/[id]/formation-actions";
import { readMatchFormation, supportsMatchFormation, toFormationPlayers } from "@/lib/domain/match-formation";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { DeleteMatchForm } from "@/components/admin/delete-match-form";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { withShareTracking } from "@/lib/growth";
import { formatMatchDateTime, matchIsoToDateInput, matchIsoToTimeInput } from "@/lib/match-datetime";
import { withOrgQuery } from "@/lib/org";
import { buildAbsolutePublicUrl } from "@/lib/public-url";
import { getAdminMatchDetails } from "@/lib/queries/admin";
import { getAdminMatchSubstitutes } from "@/lib/queries/admin-match-extras";
import { getActiveMatchVenues } from "@/lib/queries/match-venues";
import { supportsMatchExtras } from "@/lib/domain/match-scorers";
import { supportsPositionBalancing } from "@/lib/domain/player-positions";
import { resolveMatchTeamLabels } from "@/lib/team-labels";

export default async function AdminMatchDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ org?: string; error?: string; lineupSaved?: string }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const { admin, selectedOrganization } = await requireAdminOrganization(resolvedSearchParams.org);
  const writeAccess = await getOrganizationWriteAccess(admin, selectedOrganization.id);
  if (!writeAccess.canWrite) {
    const target = withOrgQuery("/admin", selectedOrganization.slug);
    const separator = target.includes("?") ? "&" : "?";
    redirect(`${target}${separator}error=${encodeURIComponent(writeAccess.reason ?? "No tienes permisos para editar este grupo.")}`);
  }
  const details = await getAdminMatchDetails(id, selectedOrganization.id);
  if (!details) notFound();
  const [substitutes, venues] = await Promise.all([
    supportsMatchExtras(details.match.modality) ? getAdminMatchSubstitutes(id, selectedOrganization.id) : [],
    getActiveMatchVenues(selectedOrganization.id)
  ]);
  const activeVenue = venues.find((venue) => venue.id === details.match.venue_id);
  const currentVenueLabel = activeVenue?.name ?? (details.match.location
    ? `${details.match.location} (${details.match.venue_id ? "archivada" : "ubicación anterior"})`
    : null);

  const confirmAction = confirmOptionAction.bind(null, id, selectedOrganization.id);
  const regenerateAction = regenerateOptionsAction.bind(null, id, selectedOrganization.id);
  const matchUpdateAction = updateMatchAction.bind(null, id, selectedOrganization.id);
  const teamLabelsUpdateAction = updateMatchTeamLabelsAction.bind(null, id, selectedOrganization.id);
  const isFinished = details.match.status === "finished";
  const deleteAction = deleteMatchAction.bind(null, id, selectedOrganization.id, details.match.status, details.match.result_version);
  const canDeleteMatch =
    details.match.status === "draft" ||
    (details.match.status === "confirmed" && !details.result) ||
    isFinished;
  const matchLabel = `${details.match.modality} del ${formatMatchDateTime(details.match.scheduled_at)}`;
  const confirmedOption = details.options.find((option) => option.is_confirmed) ?? null;
  const visibleOptions = confirmedOption ? [confirmedOption] : details.options;
  const publicMatchPath = withOrgQuery(`/matches/${id}`, selectedOrganization.slug);
  const publicMatchUrl = buildAbsolutePublicUrl(withShareTracking(publicMatchPath, "match"));
  const resultHref = withOrgQuery(`/admin/matches/${id}/result`, selectedOrganization.slug);
  const teamLabels = resolveMatchTeamLabels(details.match);
  const canManageResult = details.match.status === "confirmed" || isFinished;
  const formationTeams = confirmedOption ? {
    teamA: toFormationPlayers(confirmedOption.teamA, details.match.goalkeeper_player_ids),
    teamB: toFormationPlayers(confirmedOption.teamB, details.match.goalkeeper_player_ids)
  } : null;
  const savedFormation = formationTeams ? readMatchFormation(details.match.formation_data, details.match.modality, formationTeams) : null;

  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} compact={!confirmedOption} />

      {resolvedSearchParams.error ? (
        <p className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm font-semibold text-danger" role="alert">
          {resolvedSearchParams.error}
        </p>
      ) : null}
      {resolvedSearchParams.lineupSaved === "1" && details.match.status === "confirmed" ? (
        <p className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-100" role="status">
          Convocatoria actualizada. El enlace sigue siendo el mismo.
          {!savedFormation ? " Se muestra la lista de jugadores. Podés ajustar la formación antes de compartir." : ""}
        </p>
      ) : null}

      {confirmedOption ? <Card>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{selectedOrganization.name}</p>
        <h1 className="mt-2 text-2xl font-black text-white">{details.result ? "Partido finalizado" : "Equipos confirmados"}</h1>
        <p className="mt-1 break-words text-sm text-slate-300">{formatMatchDateTime(details.match.scheduled_at)} · {details.match.modality} · {details.match.location || "Cancha por confirmar"}</p>
        <p className="mt-2 text-lg font-semibold text-slate-200">{details.result ? `${teamLabels.teamA} ${details.result.score_a} – ${details.result.score_b} ${teamLabels.teamB}` : "Compartí los equipos. Después del partido, cargá el resultado."}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground" href={details.result ? withOrgQuery(`/admin/matches/new?repeat=${id}`, selectedOrganization.slug) : "#compartir-equipos"}>
            {details.result ? "Repetir este partido" : "Compartir equipos"}
          </Link>
          {canManageResult ? <Link className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold" href={resultHref}>{details.result ? "Modificar resultado" : "Cargar resultado"}</Link> : null}
          {confirmedOption && details.match.status === "confirmed" ? <>
            <Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold" href={withOrgQuery(`/admin/matches/${id}/lineup`, selectedOrganization.slug)}>Cambiar convocados</Link>
            {supportsMatchFormation(details.match.modality) ? <Link className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-emerald-300 hover:underline" href="#formaciones">Ajustar formación</Link> : null}
            <Link className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-emerald-300 hover:underline" href={publicMatchPath}>Ver como jugador</Link>
          </> : null}
          {isFinished ? (
            <Link className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-slate-300 hover:underline" href="#eliminar-partido">
              Eliminar partido
            </Link>
          ) : null}
        </div>
      </Card> : null}

      {confirmedOption ? (
        <Card id="compartir-equipos">
          <CardTitle>{isFinished ? "Nombres de los equipos" : "Compartir equipos"}</CardTitle>
          <CardDescription className="mt-1">
            {isFinished ? "Podés corregir los nombres que aparecen en el historial." : "Personalizá los nombres si querés y compartí el enlace con tu grupo."}
          </CardDescription>
          <MatchTeamLabelsShareForm
            action={teamLabelsUpdateAction}
            key={`${id}:${details.match.team_a_label}:${details.match.team_b_label}`}
            canShare={details.match.status === "confirmed"}
            initialTeamALabel={details.match.team_a_label}
            initialTeamBLabel={details.match.team_b_label}
            matchUrl={publicMatchUrl}
            scheduledAt={details.match.scheduled_at}
            location={details.match.location}
            substitutes={substitutes.map((player) => ({ name: player.fullName, team: player.initialTeam === "OUT" ? null : player.initialTeam }))}
          />
        </Card>
      ) : null}

      {formationTeams && details.match.status === "confirmed" && supportsMatchFormation(details.match.modality) ? (
        <MatchFormationEditor
          action={saveMatchFormationAction.bind(null, id, selectedOrganization.id)}
          initialFormation={savedFormation}
          initialVersion={details.match.formation_version ?? 0}
          key={`${id}:${confirmedOption?.id}:${details.match.result_version}`}
          modality={details.match.modality}
          teamLabels={teamLabels}
          teams={formationTeams}
        />
      ) : null}

      <Card className="scroll-mt-24" id="opciones-equipos">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            {confirmedOption ? <CardTitle>Equipo confirmado</CardTitle> : <h1 className="text-lg font-bold text-white">Opciones de equipos</h1>}
            <CardDescription>
              {confirmedOption
                ? "Esta es la opción confirmada para el partido."
                : `${matchLabel} · Elegí una propuesta para compartir. El equilibrio refleja los niveles al generarla.`}
            </CardDescription>
          </div>
          {details.match.status === "draft" ? (
            <form action={regenerateAction}>
              <FormSubmitButton pendingLabel="Generando…" variant="ghost">
                Regenerar opciones
              </FormSubmitButton>
            </form>
          ) : null}
        </div>
        <TeamOptionsList confirmAction={details.match.status === "draft" ? confirmAction : undefined} options={visibleOptions.map((option) => ({
          isConfirmed: option.is_confirmed, optionId: option.id, optionNumber: option.option_number,
          hasSavedLineup: Array.isArray(details.match.lineup_snapshot) && details.match.lineup_snapshot.length > 0,
          ratingDiff: Number(option.rating_diff), ratingSumA: Number(option.rating_sum_a), ratingSumB: Number(option.rating_sum_b),
          showPositions: supportsPositionBalancing(details.match.modality), goalkeeperPlayerIds: details.match.goalkeeper_player_ids,
          teamALabel: teamLabels.teamA, teamBLabel: teamLabels.teamB, teamA: option.teamA, teamB: option.teamB
        }))} />
      </Card>

      {substitutes.length ? <Card>
        <CardTitle>Banco de suplentes</CardTitle>
        <CardDescription>Al cargar el resultado, confirmá en qué equipo jugó cada suplente para que reciba sus puntos.</CardDescription>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{substitutes.map((participant) => <li className="flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950/50 p-3" key={participant.participantId}>
          <span className="min-w-0 break-words text-sm font-semibold">{participant.fullName}</span>
          <span className="shrink-0 rounded-full bg-amber-400/10 px-2 py-1 text-xs text-amber-200">{participant.initialTeam === "A" ? teamLabels.teamA : participant.initialTeam === "B" ? teamLabels.teamB : "Sin equipo"}</span>
        </li>)}</ul>
      </Card> : null}

      <details className="rounded-xl border border-slate-700 bg-slate-900/40 p-4">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Editar fecha y cancha</summary>
        <form action={matchUpdateAction} className="mt-4 grid gap-3 md:grid-cols-4">
          <MatchDateTimeFields
            dateName="scheduledDate"
            defaultDate={matchIsoToDateInput(details.match.scheduled_at)}
            defaultTime={matchIsoToTimeInput(details.match.scheduled_at)}
            requiredTime
            timeName="scheduledTime"
          />
          <MatchVenueSelect currentVenue={{ id: details.match.venue_id, label: currentVenueLabel }}
            key={`${details.match.venue_id}:${currentVenueLabel}`} venues={venues} />
          <div className="flex items-end">
            <Button className="w-full" type="submit" variant="secondary">
              Guardar cambios
            </Button>
          </div>
        </form>
      </details>

      {canDeleteMatch ? (
        <Card id={isFinished ? "eliminar-partido" : undefined} className={isFinished ? "scroll-mt-4" : undefined}>
          <CardTitle>Eliminar partido</CardTitle>
          <CardDescription>
            {isFinished
              ? `Al borrar el partido ${matchLabel}, también se eliminarán su resultado y sus estadísticas, y se actualizará el ranking.`
              : details.match.status === "confirmed"
                ? "El enlace que compartiste dejará de funcionar. Esta acción no se puede deshacer."
                : "Se borrarán el borrador y sus opciones de equipos. Esta acción no se puede deshacer."}
          </CardDescription>
          <DeleteMatchForm
            action={deleteAction}
            organizationId={selectedOrganization.id}
            confirmMessage={`¿Borrar definitivamente el partido ${matchLabel}?${details.match.status === "confirmed" ? " El enlace compartido dejará de funcionar." : ""}`}
          />
        </Card>
      ) : null}

      <Link className="text-sm font-semibold text-emerald-300 hover:underline" href={withOrgQuery("/admin", selectedOrganization.slug)}>
        Volver al panel del grupo
      </Link>
    </div>
  );
}
