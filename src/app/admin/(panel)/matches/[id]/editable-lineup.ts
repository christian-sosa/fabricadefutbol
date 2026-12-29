import { readMatchLineupSnapshot } from "@/lib/domain/match-sheet";
import { supportsMatchExtras } from "@/lib/domain/match-scorers";
import { type getAdminMatchDetails, getSelectablePlayers } from "@/lib/queries/admin";
import { getAdminMatchSubstitutes } from "@/lib/queries/admin-match-extras";
import type { TeamSide } from "@/types/domain";

type OptionMember = {
  id: string;
  full_name: string;
  current_rating: number;
  is_guest: boolean;
};

// A saved sheet also contains absences. The confirmed option only contains those still playing.
export async function getEditableLineup(details: NonNullable<Awaited<ReturnType<typeof getAdminMatchDetails>>>) {
  const { id, organization_id: organizationId, modality } = details.match;
  const [selectablePlayers, substitutes] = await Promise.all([
    getSelectablePlayers(organizationId),
    supportsMatchExtras(modality) ? getAdminMatchSubstitutes(id, organizationId) : []
  ]);
  const substituteIds = new Set(substitutes.map(({ participantId }) => participantId));
  const option = details.options.find((row) => row.is_confirmed);
  function members(team: OptionMember[], initialTeam: TeamSide) {
    return team.map((member) => {
      const source = member.is_guest ? "guest" as const : "player" as const;
      const participantId = `${source}:${member.id}`;
      return { participantId, fullName: member.full_name, rating: Number(member.current_rating), source,
        initialTeam, isSubstitute: substituteIds.has(participantId) };
    });
  }
  const confirmed = option ? [...members(option.teamA, "A"), ...members(option.teamB, "B")] : [];
  const availablePlayers = selectablePlayers.map((player) => ({
    id: player.id,
    fullName: player.full_name,
    rating: Number(player.current_rating)
  }));
  const ratings = new Map(availablePlayers.map((player) => [`player:${player.id}`, player.rating]));
  for (const participant of [...confirmed, ...substitutes]) ratings.set(participant.participantId, participant.rating);
  const snapshot = readMatchLineupSnapshot(details.match.lineup_snapshot);
  const participants = snapshot.length ? snapshot.map((participant) => ({
    ...participant,
    initialTeam: participant.team,
    isSubstitute: substituteIds.has(participant.participantId),
    rating: ratings.get(participant.participantId) ?? 1000
  })) : confirmed;
  const included = new Set(participants.map(({ participantId }) => participantId));
  return {
    participants: [...participants, ...substitutes.filter(({ participantId }) => !included.has(participantId))],
    availablePlayers,
    absencePenaltyParticipantIds: snapshot.filter(({ penalized }) => penalized).map(({ participantId }) => participantId)
  };
}
