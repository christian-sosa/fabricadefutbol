export function buildBalanceSummary(params: {
  ratingDiff: number;
  ratingSumA: number;
  ratingSumB: number;
  teamALabel: string;
  teamBLabel: string;
  playersPerTeam: number;
}) {
  const { ratingDiff, ratingSumA, ratingSumB, teamALabel, teamBLabel, playersPerTeam } = params;
  const leadingTeamLabel = ratingSumA > ratingSumB ? teamALabel : teamBLabel;
  const averageDiff = Math.abs(ratingDiff) / Math.max(playersPerTeam, 1);

  if (ratingDiff === 0) {
    return {
      label: "Parejo perfecto",
      detail: "Sin ventaja clara",
      tone: "excellent"
    } as const;
  }

  if (averageDiff <= 20) {
    return {
      label: "Muy parejo",
      detail: `Apenas inclina para ${leadingTeamLabel}`,
      tone: "excellent"
    } as const;
  }

  if (averageDiff <= 45) {
    return {
      label: "Buen balance",
      detail: `Leve ventaja para ${leadingTeamLabel}`,
      tone: "good"
    } as const;
  }

  if (averageDiff <= 75) {
    return {
      label: "Balance ajustado",
      detail: `${leadingTeamLabel} queda más fuerte`,
      tone: "warning"
    } as const;
  }

  return {
    label: "Para revisar",
    detail: `${leadingTeamLabel} queda bastante más fuerte`,
    tone: "danger"
  } as const;
}

export const balanceToneClassName = {
  excellent: "border-emerald-400/45 bg-emerald-500/10 text-emerald-200",
  good: "border-cyan-400/40 bg-cyan-500/10 text-cyan-200",
  warning: "border-amber-400/45 bg-amber-500/10 text-amber-100",
  danger: "border-rose-400/45 bg-rose-500/10 text-rose-100"
} as const;
