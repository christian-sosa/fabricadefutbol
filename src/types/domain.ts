import type { MatchResultInput } from "@/lib/domain/match-result";

export type MatchStatus = "draft" | "confirmed" | "finished" | "cancelled";
export type MatchModality = "5v5" | "6v6" | "7v7" | "9v9" | "10v10" | "11v11";
export type TeamSide = "A" | "B";
export type SubstituteAssignment = { participantId: string; team: TeamSide | null };
export type MatchScorerInput = NonNullable<MatchResultInput["scorers"]>[number];
export type WinnerTeam = TeamSide | "DRAW";
export type ResultAssignmentTeam = TeamSide | "OUT";
export type PlayerRecentResult = "V" | "E" | "D";
export type PlayerPosition = "GK" | "DEF" | "MID" | "FWD";

export type PlayerRatingInput = {
  id: string;
  fullName: string;
  rating: number;
  preferredPosition?: PlayerPosition | null;
  secondaryPosition?: PlayerPosition | null;
  isGoalkeeper?: boolean;
};

export type TeamOptionCandidate = {
  teamA: PlayerRatingInput[];
  teamB: PlayerRatingInput[];
  ratingSumA: number;
  ratingSumB: number;
  ratingDiff: number;
};

export type PlayerComputedStats = {
  playerId: string;
  playerName: string;
  photoPath?: string | null;
  photoUpdatedAt?: string | null;
  currentRating: number;
  allTimeRating?: number;
  initialRank: number;
  currentRank: number;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  streak: string;
  recentResults: PlayerRecentResult[];
  goals: number;
  assists: number;
  mvpCount?: number;
  /** Current activity across all seasons, independent of the ranking's season. */
  isInjured?: boolean;
  lastPlayedAt?: string | null;
  matchesSinceLastPlayed?: number;
  isAbsent?: boolean;
};

export type { MatchResultInput };
