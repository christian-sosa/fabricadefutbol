import { readAllRows } from "@/lib/queries/read-all-rows";
import { normalizeEmail } from "@/lib/org";
import type { SupabaseClient } from "@supabase/supabase-js";

// Helpers defensivos para leer invitaciones pendientes filtrando por `expires_at`
// si la columna existe. Esto permite que el codigo siga funcionando antes y
// despues de la migracion SQL que agrega `expires_at`.

let expiresAtColumnSupported: boolean | null = null;

function isMissingColumnError(errorMessage: string | null | undefined) {
  if (!errorMessage) return false;
  const normalized = errorMessage.toLowerCase();
  return (
    normalized.includes("expires_at") &&
    (normalized.includes("does not exist") ||
      normalized.includes("column") && normalized.includes("not found"))
  );
}

type InviteBase = {
  id: string;
  email: string;
  invite_token: string;
  status: string;
  created_at: string;
  expires_at?: string | null;
};

export type PendingInviteRow = InviteBase;

/** Only the invitation being replaced needs to leave the pending uniqueness index. */
export async function getInvitationAvailability(
  supabase: SupabaseClient,
  organizationId: string,
  normalizedEmail: string
) {
  const now = Date.now();
  const { data, error } = await readAllRows((from, to) => supabase.from("organization_invites")
    .select("id, email, expires_at", { count: "exact" })
    .eq("organization_id", organizationId).eq("status", "pending").order("id").range(from, to));
  if (error) throw new Error("No se pudieron verificar las invitaciones pendientes.");
  const current = data.filter((row) => isCurrent(row.expires_at, now));
  const sameEmail = (row: { email: string }) => normalizeEmail(row.email) === normalizedEmail;
  return {
    count: current.length,
    alreadyInvited: current.some(sameEmail),
    expired: data.find((row) => sameEmail(row) && !isCurrent(row.expires_at, now)),
    checkedAt: new Date(now).toISOString()
  };
}

export async function fetchPendingInvitesForOrganization(
  supabase: SupabaseClient,
  organizationId: string
): Promise<PendingInviteRow[]> {
  const selectWithExpires = "id, email, invite_token, status, created_at, expires_at";
  const selectLegacy = "id, email, invite_token, status, created_at";

  if (expiresAtColumnSupported !== false) {
    const { data, error } = await supabase
      .from("organization_invites")
      .select(selectWithExpires)
      .eq("organization_id", organizationId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (!error) {
      expiresAtColumnSupported = true;
      const now = Date.now();
      return (data ?? []).filter((row) => isCurrent(row.expires_at, now));
    }

    if (isMissingColumnError(error.message)) {
      expiresAtColumnSupported = false;
    } else {
      throw new Error(error.message);
    }
  }

  const { data: legacyData, error: legacyError } = await supabase
    .from("organization_invites")
    .select(selectLegacy)
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (legacyError) throw new Error(legacyError.message);
  return (legacyData ?? []) as PendingInviteRow[];
}

export async function countPendingInvitesByOrganization(
  supabase: SupabaseClient
): Promise<Array<{ organization_id: string }>> {
  const selectWithExpires = "organization_id, expires_at";
  const selectLegacy = "organization_id";

  if (expiresAtColumnSupported !== false) {
    const { data, error } = await readAllRows((from, to) => supabase
      .from("organization_invites")
      .select(selectWithExpires, { count: "exact" })
      .eq("status", "pending").order("id").range(from, to));

    if (!error) {
      expiresAtColumnSupported = true;
      const now = Date.now();
      return data.filter((row) => isCurrent(row.expires_at, now));
    }

    if (isMissingColumnError(error.message)) {
      expiresAtColumnSupported = false;
    } else {
      throw new Error(error.message);
    }
  }

  const { data: legacyData, error: legacyError } = await readAllRows((from, to) => supabase
    .from("organization_invites")
    .select(selectLegacy, { count: "exact" })
    .eq("status", "pending").order("id").range(from, to));

  if (legacyError) throw new Error(legacyError.message);
  return (legacyData ?? []) as Array<{ organization_id: string }>;
}

function isCurrent(expiresAt: string | null | undefined, now: number) {
  if (!expiresAt) return true;
  const ts = Date.parse(expiresAt);
  return !Number.isFinite(ts) || ts > now;
}
