"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { assertOrganizationAdminAction, getOrganizationQueryKeyById } from "@/lib/auth/admin";
import { getPlayerPhotosBucket, getSupabaseDbSchema } from "@/lib/env";
import { toUserMessage } from "@/lib/errors";
import { isNextRedirectError } from "@/lib/next-redirect";
import { logError, logInfo } from "@/lib/observability/log";
import { withOrgQuery } from "@/lib/org";
import {
  cancelPlayerPhotoUpload,
  finalizePlayerPhotoUpload,
  reservePlayerPhotoUpload
} from "@/lib/player-photo-upload-limits";
import { DEFAULT_SKILL_LEVEL, MAX_SKILL_LEVEL, MIN_SKILL_LEVEL, normalizeSkillLevel } from "@/lib/domain/skill-level";
import { playerNameKey, previewRosterImport } from "./roster-import";
import { parsePlayerNameList } from "@/lib/domain/player-name-list";
import { MATCH_MODALITIES } from "@/lib/constants";
import { readAllRows } from "@/lib/queries/read-all-rows";
import { playerPositionSchema } from "@/lib/domain/player-positions";
import {
  getOrganizationPlayerPhotoObjectPath,
  inferPlayerPhotoExtension,
  MAX_PLAYER_PHOTO_SIZE_MB,
  optimizePlayerAvatarImage
} from "@/lib/player-photos";
import { refreshOrganizationPublicSnapshotSafe } from "@/lib/queries/public";
import { REPLACEABLE_IMAGE_UPLOAD_CACHE_CONTROL } from "@/lib/storage-image-responses";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const positionFields = {
  preferredPosition: z.preprocess((value) => value === "" ? null : value, playerPositionSchema),
  secondaryPosition: z.preprocess((value) => value === "" ? null : value, playerPositionSchema)
};

function validatePositionPreferences(
  value: { preferredPosition?: string | null; secondaryPosition?: string | null },
  context: z.RefinementCtx
) {
  if (value.secondaryPosition && !value.preferredPosition) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["preferredPosition"], message: "Elegí una posición preferida antes de indicar una secundaria." });
  } else if (value.secondaryPosition && value.secondaryPosition === value.preferredPosition) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["secondaryPosition"], message: "La posición secundaria debe ser distinta de la preferida." });
  }
}

const createSchema = z.object({
  organizationId: z.string().uuid(),
  fullName: z.string().trim().min(3, "El nombre debe tener al menos 3 caracteres."),
  skillLevel: z.coerce
    .number()
    .int()
    .min(MIN_SKILL_LEVEL, "El nivel debe estar entre 1 y 7.")
    .max(MAX_SKILL_LEVEL, "El nivel debe estar entre 1 y 7."),
  ...positionFields
}).superRefine(validatePositionPreferences);

const deleteSchema = z.object({
  organizationId: z.string().uuid(),
  deletePlayerId: z.string().uuid()
});

const photoSchema = z.object({
  organizationId: z.string().uuid(),
  playerId: z.string().uuid()
});

const injurySchema = photoSchema.extend({
  isInjured: z.enum(["true", "false"], { message: "Seleccioná un estado de lesión válido." })
});

const archiveSchema = photoSchema.extend({
  archived: z.enum(["true", "false"]),
  expectedUpdatedAt: z.string().datetime({ offset: true })
});

const rowSchema = z.object({
  id: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true, message: "Recargá el plantel antes de guardar." }),
  fullName: z.string().trim().min(3, "El nombre debe tener al menos 3 caracteres."),
  skillLevel: z
    .number()
    .int()
    .min(MIN_SKILL_LEVEL, "El nivel debe estar entre 1 y 7.")
    .max(MAX_SKILL_LEVEL, "El nivel debe estar entre 1 y 7."),
  ...positionFields
}).superRefine(validatePositionPreferences);

function playersPath(organizationId: string, formData?: FormData) {
  const basePath = withOrgQuery("/admin/players", organizationId);
  const modality = MATCH_MODALITIES.find((value) => value === formData?.get("modality"));
  return modality ? basePath + (basePath.includes("?") ? "&" : "?") + "modality=" + modality : basePath;
}

function withMessage(organizationId: string, error: string | null, formData?: FormData) {
  const basePath = playersPath(organizationId, formData);
  if (!error) return basePath;
  const separator = basePath.includes("?") ? "&" : "?";
  return `${basePath}${separator}error=${encodeURIComponent(error)}&refresh=${Date.now()}`;
}

function withSuccess(organizationId: string, success: string | null, formData?: FormData) {
  const basePath = playersPath(organizationId, formData);
  if (!success) return basePath;
  const separator = basePath.includes("?") ? "&" : "?";
  return `${basePath}${separator}success=${encodeURIComponent(success)}&refresh=${Date.now()}`;
}

function rosterDestination(organizationKey: string, message: string, formData: FormData) {
  const modality = MATCH_MODALITIES.find((value) => value === formData.get("modality"));
  return `${withSuccess(organizationKey, message)}&view=edit&from=list${modality ? `&modality=${modality}` : ""}`;
}

// The private per-group limit is authoritative. Never infer it from the group name or slug.
function capacityMessage(error: { message: string; code?: string }, count: number, added: number) {
  if (error.code && error.code !== "23514") return null;
  const match = error.message.match(/cada grupo admite un m[aá]ximo de (\d+) jugadores activos/i);
  if (!match) return null;
  const limit = Number(match[1]);
  const available = Math.max(0, limit - count);
  if (added <= available) return `El plantel admite hasta ${limit} jugadores activos. Revisá el cupo antes de volver a intentar.`;
  const remaining = available === 1 ? "queda 1 lugar" : `quedan ${available} lugares`;
  const incoming = added === 1 ? "1 nuevo" : `${added} nuevos`;
  return `Hay ${incoming} y ${remaining} (máximo ${limit} jugadores activos). No se cargó la lista. Ajustala o liberá lugares en el plantel.`;
}

function readRosterForImport(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, organizationId: string) {
  return readAllRows((from, to) => supabase.from("players")
    .select("full_name, active, initial_rank, display_order", { count: "exact" })
    .eq("organization_id", organizationId).order("id").range(from, to));
}

function getOptionalPhotoFile(formData: FormData) {
  const file = formData.get("photo");
  return file instanceof File && file.size > 0 ? file : null;
}

function validatePlayerPhotoFile(file: File, organizationQueryKey: string) {
  const sizeLimitBytes = MAX_PLAYER_PHOTO_SIZE_MB * 1024 * 1024;
  if (file.size > sizeLimitBytes) {
    redirect(withMessage(organizationQueryKey, `La imagen no puede superar ${MAX_PLAYER_PHOTO_SIZE_MB} MB.`));
  }

  const extension = inferPlayerPhotoExtension(file);
  if (!extension) {
    redirect(withMessage(organizationQueryKey, "Formato no soportado. Usa JPG, JPEG, PNG o WEBP."));
  }
}

async function savePlayerPhotoForAdmin({
  supabase,
  organizationId,
  organizationQueryKey,
  playerId,
  file,
  validatePlayer = true
}: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  organizationId: string;
  organizationQueryKey: string;
  playerId: string;
  file: File;
  validatePlayer?: boolean;
}) {
  validatePlayerPhotoFile(file, organizationQueryKey);
  if (validatePlayer) {
    const { data: player, error: playerError } = await supabase
      .from("players")
      .select("id")
      .eq("id", playerId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (playerError || !player) {
      redirect(withMessage(organizationQueryKey, "No se encontro el jugador en el grupo seleccionado."));
    }
  }

  const optimizedBuffer = await optimizePlayerAvatarImage(file);
  const revision = crypto.randomUUID();
  const reservation = await reservePlayerPhotoUpload(supabase, organizationId, playerId, revision);
  const bucketName = getPlayerPhotosBucket();
  try {
    const expectedPath = getOrganizationPlayerPhotoObjectPath(getSupabaseDbSchema(), organizationId.toLowerCase(), playerId.toLowerCase(), revision);
    if (reservation.path !== expectedPath) throw new Error("No se pudo validar la reserva de la foto.");
    // The reservation commits quota and durable orphan cleanup before Storage accepts bytes.
    const { error: uploadError } = await supabase.storage.from(bucketName).upload(reservation.path, optimizedBuffer, {
      upsert: false,
      contentType: "image/webp",
      cacheControl: REPLACEABLE_IMAGE_UPLOAD_CACHE_CONTROL
    });
    if (uploadError) throw new Error("No se pudo guardar la foto en Storage. Intenta nuevamente.");
    await finalizePlayerPhotoUpload(supabase, organizationId, playerId, reservation.reservation_id);
  } catch (error) {
    try {
      await cancelPlayerPhotoUpload(supabase, organizationId, playerId, reservation.reservation_id);
    } catch (cancelError) {
      // The reservation's cleanup remains durable even if cancellation is unavailable.
      logError("players.photo.cancel.failed", cancelError, { organizationId, playerId });
    }
    throw error;
  }
  // Finalization links metadata with compare-and-swap and queues the previous revision atomically.
  const { error: snapshotError } = await supabase.from("organization_public_snapshots").delete().eq("organization_id", organizationId);
  if (snapshotError) logError("players.photo.snapshot_invalidation.failed", snapshotError, { organizationId, playerId });
}

export async function createPlayerAction(formData: FormData) {
  try {
    const parsed = createSchema.safeParse({
      organizationId: formData.get("organizationId"),
      fullName: formData.get("fullName"),
      skillLevel: formData.get("skillLevel"),
      preferredPosition: formData.get("preferredPosition"),
      secondaryPosition: formData.get("secondaryPosition")
    });

    if (!parsed.success) {
      redirect(
        withMessage(
          String(formData.get("organizationId") ?? ""),
          parsed.error.issues[0]?.message ?? "Datos invalidos."
        )
      );
    }

    await assertOrganizationAdminAction(parsed.data.organizationId);
    const organizationQueryKey = await getOrganizationQueryKeyById(parsed.data.organizationId);
    const photoFile = getOptionalPhotoFile(formData);
    if (photoFile) {
      validatePlayerPhotoFile(photoFile, organizationQueryKey);
    }
    const supabase = await createSupabaseServerClient();

    const { data: existingPlayers, error: playersError } = await readRosterForImport(supabase, parsed.data.organizationId);
    if (playersError) {
      redirect(withMessage(organizationQueryKey, "No se pudo consultar el plantel. Intentá de nuevo.", formData));
    }
    const name = playerNameKey(parsed.data.fullName);
    const existing = existingPlayers.find((player) => playerNameKey(player.full_name) === name);
    if (existing) {
      const message = existing.active
        ? "Ese nombre ya está en el plantel. Si es otra persona, diferenciá el nombre."
        : "Ese nombre ya figura fuera del plantel. Revisá la ficha existente o diferenciá el nombre si es otra persona.";
      redirect(withMessage(organizationQueryKey, message, formData));
    }
    const nextInitialRank =
      Math.max(0, ...existingPlayers.map((player) => Number(player.initial_rank) || 0)) + 1;
    const nextDisplayOrder =
      Math.max(
        0,
        ...existingPlayers.map((player) => Number(player.display_order ?? player.initial_rank) || 0)
      ) + 1;

    const { data: createdPlayer, error } = await supabase
      .from("players")
      .insert({
        organization_id: parsed.data.organizationId,
        full_name: parsed.data.fullName,
        initial_rank: nextInitialRank,
        skill_level: normalizeSkillLevel(parsed.data.skillLevel),
        preferred_position: parsed.data.preferredPosition ?? null,
        secondary_position: parsed.data.secondaryPosition ?? null,
        display_order: nextDisplayOrder
      })
      .select("id")
      .single();
    if (error || !createdPlayer) {
      redirect(withMessage(organizationQueryKey, toUserMessage(error, "No se pudo crear al jugador.")));
    }

    let photoIncomplete = false;
    if (photoFile) {
      try {
        await savePlayerPhotoForAdmin({
          supabase,
          organizationId: parsed.data.organizationId,
          organizationQueryKey,
          playerId: createdPlayer.id,
          file: photoFile,
          validatePlayer: false
        });
      } catch (photoError) {
        // The player exists already. Recover from the photo row instead of repeating this insert.
        photoIncomplete = true;
        logError("players.created.photo_incomplete", photoError, { organizationId: parsed.data.organizationId, playerId: createdPlayer.id });
      }
    }

    await refreshOrganizationPublicSnapshotSafe(parsed.data.organizationId);
    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    revalidatePath("/");
    if (photoFile) {
      revalidatePath(`/players/${createdPlayer.id}`);
      revalidatePath(`/api/player-photo/${createdPlayer.id}`);
    }
    if (photoIncomplete) {
      const notice = "Jugador creado. No pudimos completar la carga de la foto. Revisala y, si falta, volvé a subirla desde su fila.";
      redirect(`${playersPath(organizationQueryKey, formData)}&view=edit&photoPlayer=${createdPlayer.id}&notice=${encodeURIComponent(notice)}#player-${createdPlayer.id}`);
    }
    const message = photoFile ? "Jugador creado correctamente con foto." : "Jugador creado correctamente.";
    redirect(formData.get("from") === "list"
      ? rosterDestination(organizationQueryKey, message, formData)
      : withSuccess(organizationQueryKey, message, formData));
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    redirect(withMessage(String(formData.get("organizationId") ?? ""), toUserMessage(error, "Error inesperado al crear jugador.")));
  }
}

export async function bulkCreatePlayersAction(_: { error: string | null }, formData: FormData): Promise<{ error: string | null }> {
  const parsedId = z.string().uuid().safeParse(formData.get("organizationId"));
  if (!parsedId.success) return { error: "Falta un grupo válido." };
  try {
    const names = parsePlayerNameList(String(formData.get("names") ?? ""));
    await assertOrganizationAdminAction(parsedId.data);
    const supabase = await createSupabaseServerClient();
    const { data: existing, error } = await readRosterForImport(supabase, parsedId.data);
    if (error) return { error: "No se pudo consultar el plantel. Intentá de nuevo." };
    const { activeCount, newNames } = previewRosterImport(names, existing);
    if (!newNames.length) return { error: "Todos esos jugadores ya están en el grupo." };
    const initialRank = Math.max(0, ...existing.map((player) => Number(player.initial_rank) || 0));
    const displayOrder = Math.max(0, ...existing.map((player) => Number(player.display_order ?? player.initial_rank) || 0));
    const { error: insertError } = await supabase.from("players").insert(newNames.map((name, index) => ({
      organization_id: parsedId.data, full_name: name, skill_level: DEFAULT_SKILL_LEVEL,
      initial_rank: initialRank + index + 1, display_order: displayOrder + index + 1
    })));
    if (insertError) {
      const capacity = capacityMessage(insertError, activeCount, newNames.length);
      if (capacity) return { error: capacity };
      if (insertError.code === "23514") return { error: toUserMessage(insertError) };
      return { error: "No se pudo guardar la lista. Revisá el plantel antes de volver a intentar." };
    }
    await refreshOrganizationPublicSnapshotSafe(parsedId.data);
    revalidatePath("/admin");
    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    const organizationKey = await getOrganizationQueryKeyById(parsedId.data);
    const added = newNames.length === 1 ? "1 jugador cargado." : `${newNames.length} jugadores cargados.`;
    redirect(rosterDestination(organizationKey, added, formData));
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    return { error: toUserMessage(error, "No se pudo cargar la lista.") };
  }
}

export async function bulkUpdatePlayersAction(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");

  try {
    if (!organizationId) {
      redirect(withMessage("", "Falta el grupo activo."));
    }

    await assertOrganizationAdminAction(organizationId);
    const organizationQueryKey = await getOrganizationQueryKeyById(organizationId);

    const playerIds = formData.getAll("playerId").map((value) => String(value));
    const versions = formData.getAll("expectedUpdatedAt");
    if (versions.length !== playerIds.length) {
      redirect(withMessage(organizationQueryKey, "La planilla está desactualizada. Recargá el plantel antes de guardar."));
    }
    const fullNames = formData.getAll("fullName").map((value) => String(value));
    const skillLevels = formData.getAll("skillLevel").map((value) => Number(value));
    const preferredPositions = formData.getAll("preferredPosition");
    const secondaryPositions = formData.getAll("secondaryPosition");
    // Older open forms omit both fields: preserve saved preferences when they submit.
    const includesPositions = preferredPositions.length > 0 || secondaryPositions.length > 0;

    if (
      !playerIds.length ||
      playerIds.length !== fullNames.length ||
      playerIds.length !== skillLevels.length ||
      (includesPositions && (playerIds.length !== preferredPositions.length || playerIds.length !== secondaryPositions.length))
    ) {
      redirect(withMessage(organizationQueryKey, "La planilla enviada es invalida o incompleta."));
    }

    const rows = playerIds.map((id, index) => {
      const parsedRow = rowSchema.safeParse({
        id,
        expectedUpdatedAt: versions[index],
        fullName: fullNames[index],
        skillLevel: skillLevels[index],
        preferredPosition: includesPositions ? preferredPositions[index] : undefined,
        secondaryPosition: includesPositions ? secondaryPositions[index] : undefined
      });

      if (!parsedRow.success) {
        redirect(
          withMessage(
            organizationQueryKey,
            parsedRow.error.issues[0]?.message ?? `No se pudo validar la fila de ${fullNames[index] || "un jugador"}.`
          )
        );
      }

      return parsedRow.data;
    });

    const idsSet = new Set(rows.map((row) => row.id));
    if (idsSet.size !== rows.length) {
      redirect(withMessage(organizationQueryKey, "Hay IDs de jugadores duplicados en la planilla."));
    }

    if (new Set(rows.map((row) => playerNameKey(row.fullName))).size !== rows.length) {
      redirect(withMessage(organizationQueryKey, "Hay nombres repetidos. Usá un nombre o apodo distinto para cada jugador.", formData));
    }

    const supabase = await createSupabaseServerClient();
    // Keep the exact Postgres timestamps. Date conversion loses microseconds.
    const { data: changed, error: saveError } = await supabase.rpc("save_group_roster", {
      p_organization_id: organizationId,
      p_rows: rows.map((row) => ({
        id: row.id,
        expected_updated_at: row.expectedUpdatedAt,
        full_name: row.fullName,
        skill_level: normalizeSkillLevel(row.skillLevel),
        ...(includesPositions ? { preferred_position: row.preferredPosition ?? null, secondary_position: row.secondaryPosition ?? null } : {})
      }))
    });
    if (saveError) {
      const message = saveError.code === "40001"
        ? "El plantel cambió mientras editabas. No se guardó ninguna fila. Copiá tus cambios y recargá la planilla para revisar la última versión."
        : saveError.code === "23505" ? "Hay nombres repetidos. Usá un nombre o apodo distinto para cada jugador."
        : "No pudimos guardar la planilla. Revisá los datos y volvé a intentar.";
      redirect(withMessage(organizationQueryKey, message));
    }
    if (changed === null || !Number.isInteger(changed) || changed < 0 || changed > rows.length) {
      redirect(withMessage(organizationQueryKey, "No pudimos confirmar el guardado. Recargá el plantel y revisá los cambios."));
    }
    if (changed > 0) await refreshOrganizationPublicSnapshotSafe(organizationId);
    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    revalidatePath("/");
    const message = "Se guardaron todos los cambios de la planilla.";
    redirect(formData.get("from") === "list"
      ? rosterDestination(organizationQueryKey, message, formData)
      : withSuccess(organizationQueryKey, message, formData));
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    redirect(withMessage(organizationId, toUserMessage(error, "No se pudo guardar la planilla.")));
  }
}

export async function setPlayerInjuryAction(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");

  try {
    const parsed = injurySchema.safeParse({
      organizationId: formData.get("organizationId"),
      playerId: formData.get("playerId"),
      isInjured: formData.get("isInjured")
    });
    if (!parsed.success) {
      redirect(withMessage(organizationId, "No se pudo validar el jugador o el estado de lesión."));
    }

    await assertOrganizationAdminAction(parsed.data.organizationId);
    const organizationQueryKey = await getOrganizationQueryKeyById(parsed.data.organizationId);
    const supabase = await createSupabaseServerClient();
    const isInjured = parsed.data.isInjured === "true";

    // Send the intended state, not a toggle: retries must never undo the change.
    const { data: updatedPlayers, error } = await supabase.from("players")
      .update({ is_injured: isInjured })
      .eq("id", parsed.data.playerId)
      .eq("organization_id", parsed.data.organizationId)
      .select("id");

    if (error) {
      redirect(withMessage(organizationQueryKey, toUserMessage(error, "No se pudo guardar el estado de lesión.")));
    }
    if (!updatedPlayers?.length) {
      redirect(withMessage(organizationQueryKey, "No se encontró el jugador en el grupo seleccionado. Recargá la planilla."));
    }

    await refreshOrganizationPublicSnapshotSafe(parsed.data.organizationId);
    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    revalidatePath(`/players/${parsed.data.playerId}`);
    revalidatePath("/");
    const message = isInjured
      ? "Jugador marcado como lesionado. Sigue visible en el ranking y no se cuenta como inactivo."
      : "Jugador marcado como recuperado. Se vuelve a considerar su asistencia habitual.";
    redirect(`${withSuccess(organizationQueryKey, message, formData)}&view=edit#player-${parsed.data.playerId}`);
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    redirect(withMessage(organizationId, toUserMessage(error, "No se pudo guardar el estado de lesión.")));
  }
}

export async function setPlayerArchivedAction(formData: FormData) {
  const parsed = archiveSchema.safeParse({
    organizationId: formData.get("organizationId"),
    playerId: formData.get("playerId"),
    archived: formData.get("archived"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt")
  });
  if (!parsed.success) redirect(withMessage("", "Recargá el plantel para verificar los datos del jugador."));

  const { organizationId, playerId, archived, expectedUpdatedAt } = parsed.data;
  await assertOrganizationAdminAction(organizationId);
  const key = await getOrganizationQueryKeyById(organizationId);
  const supabase = await createSupabaseServerClient();
  const archive = archived === "true";
  const { data: changed, error } = await supabase.rpc("set_group_player_archived", {
    p_organization_id: organizationId,
    p_player_id: playerId,
    p_archived: archive,
    p_expected_updated_at: expectedUpdatedAt
  });
  if (error || typeof changed !== "boolean") {
    const errors: Record<string, string> = {
      PT409: "Resolvé primero el partido pendiente de este jugador. Después vas a poder archivarlo.",
      "40001": "La ficha cambió mientras editabas. Recargá el plantel y revisá el jugador.",
      "42501": "No podés cambiar el archivo de este jugador en el grupo seleccionado.",
      "23514": "No hay lugar en el plantel. Liberá un lugar antes de reincorporar al jugador."
    };
    redirect(withMessage(key, errors[error?.code ?? ""] ?? "No pudimos confirmar el cambio. Recargá el plantel para comprobarlo."));
  }
  if (changed) await refreshOrganizationPublicSnapshotSafe(organizationId);
  for (const path of ["/admin/players", "/admin", "/admin/matches/new", "/groups", "/ranking", "/players", `/players/${playerId}`, "/"]) {
    revalidatePath(path);
  }
  const message = archive
    ? "Jugador archivado. Conserva sus partidos y estadísticas. Podés recuperarlo en Archivados."
    : "El jugador volvió al plantel con sus partidos y estadísticas.";
  redirect(`${withSuccess(key, message, formData)}&view=edit`);
}

export async function deletePlayerAction(formData: FormData) {
  try {
    const parsed = deleteSchema.safeParse({
      organizationId: formData.get("organizationId"),
      deletePlayerId: formData.get("deletePlayerId")
    });

    if (!parsed.success) {
      redirect(
        withMessage(
          String(formData.get("organizationId") ?? ""),
          parsed.error.issues[0]?.message ?? "Datos inválidos.",
          formData
        )
      );
    }

    await assertOrganizationAdminAction(parsed.data.organizationId);
    const organizationQueryKey = await getOrganizationQueryKeyById(parsed.data.organizationId);
    const supabase = await createSupabaseServerClient();

    const { data: playerToDelete, error: playerError } = await supabase
      .from("players")
      .select("id, full_name")
      .eq("id", parsed.data.deletePlayerId)
      .eq("organization_id", parsed.data.organizationId)
      .maybeSingle();

    if (playerError || !playerToDelete) {
      redirect(withMessage(organizationQueryKey, "No se encontró el jugador seleccionado.", formData));
    }

    const { data: deletion, error: deleteError } = await supabase.rpc("delete_group_player", {
      p_player_id: parsed.data.deletePlayerId,
      p_organization_id: parsed.data.organizationId
    });

    if (deleteError) {
      const cannotDeleteDueToHistory = deleteError.code === "23503";
      redirect(
        withMessage(
          organizationQueryKey,
          deleteError.code === "PT409"
            ? "Resolvé primero el partido pendiente de este jugador. Después vas a poder sacarlo del plantel."
            : cannotDeleteDueToHistory
              ? "No se puede eliminar este jugador porque está vinculado a partidos ya registrados."
              : toUserMessage(deleteError, "No se pudo eliminar el jugador."),
          formData
        )
      );
    }

    await refreshOrganizationPublicSnapshotSafe(parsed.data.organizationId);
    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    revalidatePath("/");
    const preserved = deletion && typeof deletion === "object" && !Array.isArray(deletion) && deletion.disposition === "archived";
    redirect(withSuccess(organizationQueryKey, preserved
      ? `${playerToDelete.full_name} salió del plantel. Se conservaron sus partidos y estadísticas.`
      : `Jugador ${playerToDelete.full_name} eliminado.`, formData));
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    redirect(withMessage(String(formData.get("organizationId") ?? ""), toUserMessage(error, "No se pudo eliminar el jugador."), formData));
  }
}

export async function uploadPlayerPhotoAction(formData: FormData) {
  const startedAt = Date.now();
  try {
    const parsed = photoSchema.safeParse({
      organizationId: formData.get("organizationId"),
      playerId: formData.get("playerId")
    });

    if (!parsed.success) {
      redirect(
        withMessage(
          String(formData.get("organizationId") ?? ""),
          parsed.error.issues[0]?.message ?? "Datos invalidos."
        )
      );
    }

    const admin = await assertOrganizationAdminAction(parsed.data.organizationId);
    const organizationQueryKey = await getOrganizationQueryKeyById(parsed.data.organizationId);

    const file = formData.get("photo");
    if (!(file instanceof File) || file.size <= 0) {
      redirect(withMessage(organizationQueryKey, "Selecciona una imagen para subir."));
    }

    const supabase = await createSupabaseServerClient();
    await savePlayerPhotoForAdmin({
      supabase,
      organizationId: parsed.data.organizationId,
      organizationQueryKey,
      playerId: parsed.data.playerId,
      file
    });

    revalidatePath("/admin/players");
    revalidatePath("/players");
    revalidatePath("/ranking");
    revalidatePath(`/players/${parsed.data.playerId}`);
    revalidatePath(`/api/player-photo/${parsed.data.playerId}`);
    logInfo("players.photo.upload.succeeded", {
      organizationId: parsed.data.organizationId,
      playerId: parsed.data.playerId,
      adminId: admin.userId,
      durationMs: Date.now() - startedAt
    });
    redirect(withSuccess(organizationQueryKey, "Foto subida correctamente.", formData));
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    logError("players.photo.upload.failed", error, {
      organizationId: String(formData.get("organizationId") ?? ""),
      playerId: String(formData.get("playerId") ?? ""),
      durationMs: Date.now() - startedAt
    });
    redirect(withMessage(String(formData.get("organizationId") ?? ""), toUserMessage(error, "No se pudo subir la foto.")));
  }
}
