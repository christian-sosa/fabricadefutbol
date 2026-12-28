import type { TeamSide } from "@/types/domain";

export type ManualParticipant = {
  participantId: string;
  fullName: string;
  level: string;
  trend?: string;
  score: number;
  goalkeeper: boolean;
  guest?: boolean;
};

// Start with the keepers. Preserve previous picks when someone is replaced,
// then fill free places with the strongest available player on the weaker side.
export function distributeManualTeams(players: ManualParticipant[], picks: Record<string, TeamSide>) {
  const byPriority = [...players].sort((a, b) =>
    Number(b.goalkeeper) - Number(a.goalkeeper)
    || Number(Boolean(picks[b.participantId])) - Number(Boolean(picks[a.participantId]))
    || b.score - a.score
  );
  const count = { A: 0, B: 0 };
  const scores = { A: 0, B: 0 };
  const capacity = Math.ceil(players.length / 2);
  const sides: Record<string, TeamSide> = {};
  for (const player of byPriority) {
    const preferred = picks[player.participantId];
    const lighter = count.A === count.B ? scores.A <= scores.B : count.A < count.B;
    const side: TeamSide = preferred && count[preferred] < capacity && !(player.goalkeeper && count[preferred])
      ? preferred
      : lighter ? "A" : "B";
    sides[player.participantId] = side;
    count[side]++;
    scores[side] += player.score;
  }
  return { sides, scores, count };
}
