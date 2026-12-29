"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ACTIVE_ORG_COOKIE, ACTIVE_ORG_COOKIE_MAX_AGE } from "@/lib/active-org";

type ActiveGroup = { slug: string; name?: string };
const GroupContext = createContext<ActiveGroup | null>(null);
const SetGroupContext = createContext<((group: ActiveGroup | null) => void) | null>(null);

export function PublicGroupProvider({ children }: { children: ReactNode }) {
  const [group, setGroup] = useState<ActiveGroup | null>(null);
  return (
    <SetGroupContext.Provider value={setGroup}>
      <GroupContext.Provider value={group}>{children}</GroupContext.Provider>
    </SetGroupContext.Provider>
  );
}

export function useActivePublicGroup() {
  return useContext(GroupContext);
}

// Se monta únicamente cuando el servidor ya resolvió un grupo público válido.
// El prefetch de otro enlace no debe cambiar la selección del usuario.
export function ActivePublicGroup({ slug, name }: ActiveGroup) {
  const setGroup = useContext(SetGroupContext);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("org") !== slug) {
      url.searchParams.set("org", slug);
      window.history.replaceState(null, "", url);
    }
    setGroup?.({ slug, name });
    document.cookie = `${ACTIVE_ORG_COOKIE}=${encodeURIComponent(slug)}; Path=/; Max-Age=${ACTIVE_ORG_COOKIE_MAX_AGE}; SameSite=Lax`;
    return () => setGroup?.(null);
  }, [slug, name, setGroup]);
  return null;
}
