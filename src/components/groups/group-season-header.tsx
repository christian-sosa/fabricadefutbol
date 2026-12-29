import Link from "next/link";
import { ActivePublicGroup } from "@/components/groups/active-public-group";
import type { ReactNode } from "react";

import { buildSeasonHref } from "@/components/groups/season-filter-links";
import { SeasonYearRefresh } from "@/components/groups/season-closing-countdown";
import { cn } from "@/lib/utils";

type GroupSeasonHeaderProps = {
  page: "/ranking" | "/matches";
  group: { name: string; slug: string } | null;
  season: string;
  children: ReactNode;
};

export function GroupSeasonHeader({ page, group, season, children }: GroupSeasonHeaderProps) {
  const title = page === "/ranking" ? "Ranking" : "Historial de partidos";
  if (!group) return <header className="space-y-4"><h1 className="text-2xl font-black">{title}</h1>{children}</header>;

  return (
    <header className="space-y-2">
      <ActivePublicGroup name={group.name} slug={group.slug} />
      <SeasonYearRefresh initialNow={new Date().toISOString()} />
      <div className="relative">
        <h1 aria-label={title} aria-describedby="season-group-name" className="flex min-h-11 flex-wrap items-center gap-x-3 break-words pr-32 text-xl font-extrabold tracking-tight text-white lg:text-3xl">
          <span className="sr-only lg:not-sr-only">{title}</span>
          <span aria-hidden="true" className="hidden text-slate-600 lg:inline">/</span>
          <span id="season-group-name" className="min-w-0 [overflow-wrap:anywhere] lg:font-semibold lg:text-slate-300">{group.name}</span>
        </h1>
        <details className="group" key={group.slug}>
          <summary className="absolute right-0 top-0 flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg text-xs font-semibold text-slate-300 hover:text-accent lg:text-sm [&::-webkit-details-marker]:hidden">
            Cambiar grupo
            <svg aria-hidden="true" className="h-4 w-4 transition group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div className="py-3">{children}</div>
        </details>
      </div>
      <nav aria-label="Estadísticas del grupo" className="grid grid-cols-2 gap-2 border-b border-slate-800 lg:hidden">
        {(["/ranking", "/matches"] as const).map((path) => (
          <Link key={path} href={buildSeasonHref(path, group.slug, season)} aria-current={page === path ? "page" : undefined}
            className={cn("flex min-h-11 items-center justify-center gap-2 border-b-[3px] text-sm font-semibold",
              page === path ? "border-accent text-accent" : "border-transparent text-slate-400 hover:text-white")}>
            <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
              {path === "/ranking"
                ? <path d="M7 3h10v7a5 5 0 0 1-10 0V3Zm0 2H3v2a5 5 0 0 0 4.5 5M17 5h4v2a5 5 0 0 1-4.5 5M12 15v4m-4 2h8m-6 0 2-2 2 2" />
                : <><rect height="17" rx="2" width="18" x="3" y="5" /><path d="M16 3v4M8 3v4M3 11h18M8 16h2M14 16h2" /></>}
            </svg>
            {path === "/ranking" ? "Ranking" : "Historial"}
          </Link>
        ))}
      </nav>
    </header>
  );
}
