import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { MatchLineupEditor } from "@/components/admin/match-lineup-editor";
import { Card, CardDescription } from "@/components/ui/card";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { formatMatchDateTime } from "@/lib/match-datetime";
import { withOrgQuery } from "@/lib/org";
import { getAdminMatchDetails } from "@/lib/queries/admin";
import { resolveMatchTeamLabels } from "@/lib/team-labels";

import { updateLineupFormAction } from "../actions";
import { getEditableLineup } from "../editable-lineup";

export default async function MatchLineupPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ org?: string }>;
}) {
  const [{ id }, { org }] = await Promise.all([params, searchParams]);
  const { admin, selectedOrganization } = await requireAdminOrganization(org);
  const writeAccess = await getOrganizationWriteAccess(admin, selectedOrganization.id);
  if (!writeAccess.canWrite) redirect(withOrgQuery("/admin", selectedOrganization.slug));
  const details = await getAdminMatchDetails(id, selectedOrganization.id);
  if (!details) notFound();
  const matchHref = withOrgQuery(`/admin/matches/${id}`, selectedOrganization.slug);
  if (details.match.status !== "confirmed" || details.result || !details.options.some((option) => option.is_confirmed)) {
    redirect(matchHref);
  }
  const lineup = await getEditableLineup(details);
  const labels = resolveMatchTeamLabels(details.match);
  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} />
      <Card>
        <h1 className="text-xl font-bold text-white">Cambiar convocados</h1>
        <CardDescription className="mt-1 break-words text-slate-300">
          {formatMatchDateTime(details.match.scheduled_at)} · {details.match.modality} · {details.match.location || "Cancha por confirmar"}
        </CardDescription>
        <p className="mt-3 text-sm text-slate-300">
          Marcá «No juega» para una baja y agregá a quien lo reemplaza. Al guardar se actualiza el mismo enlace sin cerrar el partido ni cambiar puntos.
          {details.match.formation_data ? " Si cambia alguien en cancha, revisá los puestos antes de compartir de nuevo." : ""}
        </p>
        <MatchLineupEditor
          key={`${id}:${details.match.result_version}`}
          action={updateLineupFormAction.bind(null, id, selectedOrganization.id)}
          existingParticipants={lineup.participants}
          availablePlayers={lineup.availablePlayers}
          goalkeeperPlayerIds={details.match.goalkeeper_player_ids}
          expectedVersion={details.match.result_version}
          teamALabel={labels.teamA}
          teamBLabel={labels.teamB}
        />
      </Card>
      <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 hover:underline" href={matchHref}>
        Volver al partido sin guardar
      </Link>
    </div>
  );
}
