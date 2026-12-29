import { isMatchId } from "@/lib/match-history-navigation";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";

import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { NewMatchForm, type NewMatchDefaults } from "@/components/admin/new-match-form";
import { Card, CardDescription } from "@/components/ui/card";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { getCurrentMatchDateInput, getCurrentMatchDateTimeIso, matchIsoToTimeInput } from "@/lib/match-datetime";
import { getNextWeeklyMatchDate } from "@/lib/repeat-match";
import { TEAM_SIZE_BY_MODALITY } from "@/lib/constants";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MatchModality, SubstituteAssignment } from "@/types/domain";
import { withOrgQuery } from "@/lib/org";
import { getAdminMatchDetails, getSelectablePlayers } from "@/lib/queries/admin";
import { getActiveMatchVenues } from "@/lib/queries/match-venues";

export default async function NewMatchPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; error?: string; repeat?: string; modality?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { admin, selectedOrganization } = await requireAdminOrganization(resolvedSearchParams.org);
  const writeAccess = await getOrganizationWriteAccess(admin, selectedOrganization.id);
  if (!writeAccess.canWrite) {
    const target = withOrgQuery("/admin", selectedOrganization.slug);
    const separator = target.includes("?") ? "&" : "?";
    redirect(`${target}${separator}error=${encodeURIComponent(writeAccess.reason ?? "No tienes permisos para editar este grupo.")}`);
  }
  const [players, venues] = await Promise.all([
    getSelectablePlayers(selectedOrganization.id),
    getActiveMatchVenues(selectedOrganization.id)
  ]);
  const defaultModality = resolvedSearchParams.modality && Object.hasOwn(TEAM_SIZE_BY_MODALITY, resolvedSearchParams.modality)
    ? resolvedSearchParams.modality as MatchModality : "6v6";
  let initialValues: NewMatchDefaults | undefined;
  let defaultScheduledDate = getCurrentMatchDateInput();
  if (resolvedSearchParams.repeat) {
    const supabase = await createSupabaseServerClient();
    let repeatId = resolvedSearchParams.repeat;
    if (repeatId === "last") {
      const { data, error: templateError } = await supabase.from("matches").select("id")
        .eq("organization_id", selectedOrganization.id).in("status", ["confirmed", "finished"])
        .lte("scheduled_at", getCurrentMatchDateTimeIso())
        .order("scheduled_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
      if (templateError) throw new Error(templateError.message);
      repeatId = data?.id ?? "";
    }
    if (isMatchId(repeatId)) {
      const template = await getAdminMatchDetails(repeatId, selectedOrganization.id);
      const option = template?.options.find((row) => row.is_confirmed);
      if (template && option) {
        defaultScheduledDate = getNextWeeklyMatchDate(template.match.scheduled_at);
        const members = [...option.teamA, ...option.teamB];
        const activePlayerIds = new Set(players.map((player) => player.id));
        const [{ data: guests, error: guestError }, { data: roster, error: rosterError }] = await Promise.all([
          supabase.from("match_guests").select("id, guest_name, guest_rating, is_substitute, substitute_team").eq("match_id", repeatId),
          supabase.from("match_players").select("player_id, is_substitute, substitute_team").eq("match_id", repeatId)
        ]);
        if (guestError) throw new Error(guestError.message);
        if (rosterError) throw new Error(rosterError.message);
        const substitutePlayers = (roster ?? []).filter((row) => row.is_substitute && activePlayerIds.has(row.player_id));
        const playerIds = [...new Set([
          ...members.filter((member) => !member.is_guest && activePlayerIds.has(member.id)).map((member) => member.id),
          ...substitutePlayers.map((row) => row.player_id)
        ])];
        const goalkeeperIds = (template.match.goalkeeper_player_ids ?? []).filter((id: string) => playerIds.includes(id));
        const usedGuests = new Set(members.filter((member) => member.is_guest).map((member) => member.id));
        const copiedGuests = (guests ?? []).filter((guest) => usedGuests.has(guest.id) || guest.is_substitute);
        const substituteAssignments: SubstituteAssignment[] = [
          ...substitutePlayers.map((row) => ({ participantId: `player:${row.player_id}`, team: row.substitute_team })),
          ...copiedGuests.flatMap((guest, index) => guest.is_substitute ? [{ participantId: `guest:${index + 1}`, team: guest.substitute_team }] : [])
        ];
        initialValues = {
          modality: template.match.modality,
          venueId: venues.find((venue) => venue.id === template.match.venue_id)?.id,
          scheduledTime: matchIsoToTimeInput(template.match.scheduled_at), playerIds,
          goalkeeperPlayerIds: goalkeeperIds.length === 2 ? goalkeeperIds : [],
          guests: copiedGuests.map((guest) => ({ name: guest.guest_name, rating: Number(guest.guest_rating) })),
          substituteAssignments
        };
      }
    }
  }
  const error = resolvedSearchParams.error ?? (resolvedSearchParams.repeat && !initialValues
    ? "No encontramos equipos confirmados para repetir. Podés crear un partido desde cero." : undefined);

  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} compact />

      <Card>
        <h1 className="text-lg font-bold text-white">{initialValues ? "Repetir partido" : "Crear partido"}</h1>
        <CardDescription>
          Convocá a quienes juegan y compará hasta tres opciones niveladas o armá los equipos a mano.
        </CardDescription>

        {initialValues ? <p className="mt-3 text-sm text-emerald-300">Copiamos convocados, invitados y hora. {initialValues.venueId ? "Preseleccionamos la misma cancha." : "Podés elegir una cancha para este partido."} Proponemos la próxima fecha semanal futura. Revisala y ajustá quiénes juegan. Los equipos y el resultado se cargan de nuevo.</p> : null}

        <NewMatchForm
          requestId={randomUUID()}
          defaultScheduledDate={defaultScheduledDate}
          defaultModality={defaultModality}
          initialValues={initialValues}
          error={error}
          organizationId={selectedOrganization.id}
          players={players}
          venues={venues}
        />
      </Card>
    </div>
  );
}
