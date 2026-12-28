import { z } from "zod";

import { matchScorersSchema } from "@/lib/domain/match-scorers";
import { parseGuestSkillLevelValue } from "@/lib/domain/skill-level";

const versionError = "Falta una versión válida del partido. Recargá la página.";
const version = z.number({ required_error: versionError, invalid_type_error: versionError })
  .int(versionError).nonnegative(versionError).safe(versionError);

// FormData returns null for missing fields. Number(null) would silently become version zero.
export const formResultVersion = z.string({ invalid_type_error: versionError })
  .trim().regex(/^\d+$/, versionError).transform(Number).pipe(version);

function lineupSchema(rating: z.ZodNumber) {
  return z.object({
    assignments: z.array(z.object({
      participantId: z.string().min(1),
      team: z.enum(["A", "B", "OUT"])
    })).min(1),
    newGuests: z.array(z.object({
      clientId: z.string().optional(),
      name: z.string().trim().min(1),
      rating: rating.refine((value) => parseGuestSkillLevelValue(value) !== null,
        "Seleccioná un nivel equivalente válido para cada invitado."),
      team: z.enum(["A", "B"])
    })).optional(),
    newPlayers: z.array(z.object({
      playerId: z.string().uuid(),
      team: z.enum(["A", "B"])
    })).optional(),
    absencePenaltyParticipantIds: z.array(z.string().min(1)).optional(),
    handicapTeam: z.enum(["A", "B"]).nullable().optional()
  });
}

export const formResultLineup = lineupSchema(z.coerce.number());

export const matchResultSchema = z.object({
  expectedVersion: version,
  scoreA: z.number().int().nonnegative(),
  scoreB: z.number().int().nonnegative(),
  notes: z.string().optional(),
  mvpParticipantId: z.string().min(1).nullable().optional(),
  scorers: matchScorersSchema.optional(),
  lineup: lineupSchema(z.number()).optional()
}, { invalid_type_error: "El resultado enviado está incompleto o tiene un formato inválido." });

export const matchResultResponseSchema = z.object({
  success: z.literal(true),
  organizationId: z.string().min(1),
  matchId: z.string().min(1),
  firstFinished: z.boolean(),
  resultVersion: version
});

export type MatchResultInput = z.infer<typeof matchResultSchema>;
export type MatchResultResponse = z.infer<typeof matchResultResponseSchema>;
