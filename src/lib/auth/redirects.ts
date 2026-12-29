export function resolveSafeNextPath(next: string | null | undefined, fallback = "/admin") {
  if (!next || typeof next !== "string") return fallback;
  if (!next.startsWith("/")) return fallback;
  if (next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) return fallback;

  const localOrigin = "https://redirect.invalid";
  try {
    const destination = new URL(next, localOrigin);
    if (destination.origin !== localOrigin || destination.pathname.startsWith("//")) return fallback;
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return fallback;
  }
}

export function buildPublicAdminPath(organizationKey?: string | null) {
  const preference = organizationKey?.trim();
  return preference ? `/admin?preferredOrg=${encodeURIComponent(preference)}` : "/admin";
}

export function withAuthNext(path: string, next: unknown) {
  const safeNext = resolveSafeNextPath(typeof next === "string" ? next : null);
  if (safeNext === "/admin" || safeNext === "/admin/login") return path;
  return `${path}${path.includes("?") ? "&" : "?"}next=${encodeURIComponent(safeNext)}`;
}

export function buildAdminLoginPath(next?: string | null) {
  return withAuthNext("/admin/login", next);
}
