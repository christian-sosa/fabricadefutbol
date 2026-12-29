"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";
import { withOrgQuery } from "@/lib/org";
import { MATCH_MODALITIES } from "@/lib/constants";

type AdminSubnavItem = {
  href: string;
  label: string;
  active: boolean;
};

function buildOrganizationItems(pathname: string, organizationKey: string | null, modality: string | null): AdminSubnavItem[] {
  const isMatchArea = pathname === "/admin/matches" || pathname.startsWith("/admin/matches/");
  const isAdminsArea = pathname === "/admin/admins";
  const format = MATCH_MODALITIES.find((value) => value === modality);
  const onboarding = format ? `?modality=${format}` : "";

  return [
    {
      href: withOrgQuery(`/admin${onboarding}`, organizationKey),
      label: "Resumen",
      active: pathname === "/admin"
    },
    {
      href: withOrgQuery(`/admin/players${onboarding}`, organizationKey),
      label: "Jugadores",
      active: pathname === "/admin/players"
    },
    {
      href: withOrgQuery("/admin/matches", organizationKey),
      label: "Partidos",
      active: isMatchArea
    },
    {
      href: withOrgQuery("/admin/venues", organizationKey),
      label: "Canchas",
      active: pathname === "/admin/venues"
    },
    {
      href: withOrgQuery("/admin/scorers", organizationKey),
      label: "Goleadores",
      active: pathname === "/admin/scorers"
    },
    {
      href: withOrgQuery("/admin/admins", organizationKey),
      label: "Admins",
      active: isAdminsArea
    }
  ];
}

export function AdminSubnav() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const organizationKey = searchParams.get("org");


  if (
    !pathname.startsWith("/admin") ||
    pathname.startsWith("/admin/super") ||
    pathname === "/admin/new" ||
    (pathname === "/admin" && !organizationKey)
  ) {
    return null;
  }

  const items = buildOrganizationItems(pathname, organizationKey, searchParams.get("modality"));

  if (!items.length) return null;

  return (
    <section className="border-t border-slate-800 bg-slate-950/50 p-2 sm:px-4 sm:py-3">
      <div className="space-y-3">
        <nav aria-label="Administración del grupo" className="grid grid-cols-3 gap-1 sm:grid-cols-6 sm:gap-2">
          {items.map((item) => (
            <Link
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 min-w-0 items-center justify-center rounded-xl border px-1 py-2 text-center text-xs font-semibold transition [overflow-wrap:anywhere] sm:px-2 md:text-sm",
                item.active
                  ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                  : "border-transparent text-slate-400 hover:bg-slate-800 hover:text-white"
              )}
              href={item.href}
              key={item.href}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
