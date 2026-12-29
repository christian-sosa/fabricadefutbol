import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { MatchResultEditorQuery } from "@/components/admin/match-result-editor-query";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { formatMatchDateTime } from "@/lib/match-datetime";
import { supportsMatchExtras } from "@/lib/domain/match-scorers";
import { withOrgQuery } from "@/lib/org";
import { getAdminMatchDetails } from "@/lib/queries/admin";
import { getAdminMatchScorers } from "@/lib/queries/admin-match-extras";
import { resolveMatchTeamLabels } from "@/lib/team-labels";

import { getEditableLineup } from "../editable-lineup";

export default async function AdminMatchResultPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ org?: string; error?: string }>;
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
  const enableScorers = supportsMatchExtras(details.match.modality);
  const canManageResult = details.match.status === "confirmed" || details.match.status === "finished";
  const teamLabels = resolveMatchTeamLabels(details.match);
  const [lineup, scorers] = await Promise.all([
    getEditableLineup(details),
    enableScorers ? getAdminMatchScorers(id) : []
  ]);
  const defaultMvpParticipantId = details.result?.mvp_player_id
    ? `player:${details.result.mvp_player_id}`
    : details.result?.mvp_guest_id
      ? `guest:${details.result.mvp_guest_id}`
      : null;
  const resultSavedHrefBase = withOrgQuery("/admin/matches?view=edit", selectedOrganization.slug);
  const resultSavedHref = `${resultSavedHrefBase}&success=${encodeURIComponent("Resultado guardado.")}&savedMatch=${encodeURIComponent(id)}`;

  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} />

      {resolvedSearchParams.error ? (
        <p className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm font-semibold text-danger">
          {resolvedSearchParams.error}
        </p>
      ) : null}

      <Card>
        <CardTitle>{details.result ? "Corregir resultado" : "Cargar resultado"}</CardTitle>
        <CardDescription className="mt-1 break-words text-slate-300">
          {formatMatchDateTime(details.match.scheduled_at)} · {details.match.modality} · {details.match.location || "Cancha por confirmar"}
        </CardDescription>
        {canManageResult && lineup.participants.length ? (
          <MatchResultEditorQuery
            key={`${id}:${details.match.result_version}`}
            enableScorers={enableScorers}
            defaultScorers={scorers.map((scorer) => ({ participantId: scorer.participant_id, goals: scorer.goals }))}
            availablePlayers={lineup.availablePlayers}
            expectedVersion={details.match.result_version}
            defaultAbsencePenaltyParticipantIds={lineup.absencePenaltyParticipantIds}
            defaultHandicapTeam={details.result?.handicap_team ?? null}
            defaultNotes={details.result?.notes ?? ""}
            defaultMvpParticipantId={defaultMvpParticipantId}
            defaultScoreA={details.result?.score_a ?? null}
            defaultScoreB={details.result?.score_b ?? null}
            existingParticipants={lineup.participants}
            matchId={id}
            organizationId={selectedOrganization.id}
            submitLabel={details.result ? "Guardar correccion" : "Guardar resultado y finalizar"}
            successRedirectHref={resultSavedHref}
            teamALabel={teamLabels.teamA}
            teamBLabel={teamLabels.teamB}
          />
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            Confirma una opcion de equipos para habilitar la carga de resultado cuando se juegue.
          </p>
        )}
      </Card>
      {enableScorers ? <Link className="flex min-h-11 w-fit items-center text-sm font-semibold text-emerald-300 hover:underline" href={withOrgQuery("/admin/scorers", selectedOrganization.slug)}>Ver historial privado de goleadores</Link> : null}

      <Link className="flex min-h-11 w-fit items-center text-sm font-semibold text-emerald-300 hover:underline" href={withOrgQuery(`/admin/matches/${id}`, selectedOrganization.slug)}>
        Volver a editar partido
      </Link>
    </div>
  );
}
