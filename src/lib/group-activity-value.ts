export type GroupActivityValueStage = "setup" | "first_match" | "proven";

export type GroupActivityValueInput = {
  finishedCount: number;
  pendingResultsCount: number;
  playersCount: number;
  totalMatches: number;
};

export type GroupActivityValueState = {
  description: string;
  headline: string;
  pendingResultsCount: number;
  stage: GroupActivityValueStage;
};

function getStage(params: GroupActivityValueInput): GroupActivityValueStage {
  if (params.finishedCount > 0) return "proven";
  if (params.playersCount > 0 || params.totalMatches > 0) return "first_match";
  return "setup";
}

function getStageCopy(stage: GroupActivityValueStage, pendingResultsCount: number) {
  const pendingLabel = pendingResultsCount === 1 ? "Falta 1 resultado" : `Faltan ${pendingResultsCount} resultados`;
  switch (stage) {
    case "proven":
      return {
        headline: "Estado del grupo",
        description:
          pendingResultsCount > 0
            ? `${pendingLabel} para poner al día el ranking y el historial.`
            : "Todo al día. Ya cargaste los resultados de los partidos jugados."
      };
    case "first_match":
      return {
        headline: "Estado del grupo",
        description:
          pendingResultsCount > 0
            ? `${pendingLabel} para activar el ranking y el historial.`
            : "Cuando jueguen, cargá el primer resultado para activar el ranking y el historial."
      };
    case "setup":
      return {
        headline: "Estado del grupo",
        description:
          "Cargá jugadores y armá el primer partido. Acá vas a ver si falta cargar algún resultado."
      };
  }
}

export function buildGroupActivityValueState(input: GroupActivityValueInput): GroupActivityValueState {
  const stage = getStage(input);
  const { pendingResultsCount } = input;
  const stageCopy = getStageCopy(stage, pendingResultsCount);

  return {
    description: stageCopy.description,
    headline: stageCopy.headline,
    pendingResultsCount,
    stage
  };
}
