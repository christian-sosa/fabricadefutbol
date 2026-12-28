import { SERVER_ANALYTICS_EVENTS } from "@/lib/analytics/events";
import { recordAnalyticsEvent } from "@/lib/analytics/server";
import { NextResponse } from "next/server";

import { assertOrganizationAdminAction } from "@/lib/auth/admin";
import { saveMatchResult } from "@/lib/domain/match-workflow";
import { matchResultSchema, type MatchResultResponse } from "@/lib/domain/match-result";
import { toUserMessage } from "@/lib/errors";
import { logError, logInfo, logWarn } from "@/lib/observability/log";
import { refreshOrganizationPublicSnapshotSafe } from "@/lib/queries/public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function isAuthErrorMessage(message: string) {
  return /no autorizado|debes iniciar sesion/i.test(message);
}

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ organizationId: string; matchId: string }>;
  }
) {
  const startedAt = Date.now();
  const { organizationId, matchId } = await context.params;
  if (!organizationId || !matchId) {
    logWarn("matches.result.invalid_params", {
      organizationId,
      matchId
    });
    return NextResponse.json({ error: "organizationId y matchId son requeridos." }, { status: 400 });
  }

  try {
    const admin = await assertOrganizationAdminAction(organizationId);
    const body: unknown = await request.json().catch(() => null);
    const parsed = matchResultSchema.safeParse(body);
    if (!parsed.success) {
      logWarn("matches.result.invalid_payload", {
        organizationId,
        matchId,
        issue: parsed.error.issues[0]?.message,
        durationMs: Date.now() - startedAt
      });
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Payload invalido." },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const outcome = await saveMatchResult({
      supabase,
      adminId: admin.userId,
      matchId,
      organizationId,
      resultInput: parsed.data
    });

    if (outcome.firstFinished) await recordAnalyticsEvent({
      eventName: SERVER_ANALYTICS_EVENTS.matchFinished,
      eventKey: `match_finished:${matchId}`,
      source: "result_api", adminId: admin.userId, organizationId,
      entityType: "match", entityId: matchId,
      path: `/admin/matches/${matchId}/result`,
      properties: { result_version: outcome.resultVersion, season_id: outcome.seasonId }
    });
    const snapshotStartedAt = Date.now();
    await refreshOrganizationPublicSnapshotSafe(organizationId);
    logInfo("matches.result.succeeded", {
      organizationId,
      matchId,
      adminId: admin.userId,
      snapshotDurationMs: Date.now() - snapshotStartedAt,
      durationMs: Date.now() - startedAt
    });
    return NextResponse.json({
      success: true,
      organizationId,
      matchId,
      firstFinished: outcome.firstFinished,
      resultVersion: outcome.resultVersion
    } satisfies MatchResultResponse);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : "No se pudo guardar resultado.";
    if (isAuthErrorMessage(rawMessage)) {
      logWarn("matches.result.forbidden", {
        organizationId,
        matchId,
        durationMs: Date.now() - startedAt
      });
      return NextResponse.json({ error: rawMessage }, { status: 403 });
    }
    if (/cambio mientras lo editabas/i.test(rawMessage)) {
      return NextResponse.json({ error: rawMessage }, { status: 409 });
    }
    logError("matches.result.failed", error, {
      organizationId,
      matchId,
      durationMs: Date.now() - startedAt
    });
    return NextResponse.json(
      { error: toUserMessage(error, "No se pudo guardar el resultado del partido.") },
      { status: 500 }
    );
  }
}
