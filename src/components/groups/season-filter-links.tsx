import Link from "next/link";
import type { ReactNode } from "react";

import { PreviousSeasons } from "@/components/groups/previous-seasons";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { secondaryActionClass } from "@/components/ui/styles";
import type { OrganizationSeasonOption } from "@/lib/query/types";
import { cn } from "@/lib/utils";

type SeasonFilterLinksProps = {
  basePath: string;
  currentSeason: string;
  organizationSlug?: string | null;
  seasons: OrganizationSeasonOption[];
  view?: "calendar";
};

export function buildSeasonHref(basePath: string, organizationSlug: string | null | undefined, season: string, view?: "calendar") {
  const params = new URLSearchParams();
  if (organizationSlug) params.set("org", organizationSlug);
  if (season !== "current") params.set("season", season);
  if (view) params.set("view", view);
  const queryString = params.toString().replace(/\+/g, "%20");
  return queryString ? `${basePath}?${queryString}` : basePath;
}

export function selectedSeasonOption(seasons: OrganizationSeasonOption[], currentSeason: string) {
  return seasons.find((season) => currentSeason === "current" ? season.status === "active" : season.id === currentSeason);
}

export function isUnavailableSeason(seasons: OrganizationSeasonOption[], season: string) {
  return season !== "current" && season !== "all" && !selectedSeasonOption(seasons, season);
}

export function UnavailableSeason({ basePath, organizationSlug, view }: Pick<SeasonFilterLinksProps, "basePath" | "organizationSlug" | "view">) {
  return (
    <Card className="space-y-3">
      <CardTitle>Temporada no disponible</CardTitle>
      <CardDescription>No encontramos la temporada del enlace en este grupo.</CardDescription>
      <div className="flex flex-wrap gap-2">
        <Link className={secondaryActionClass} href={buildSeasonHref(basePath, organizationSlug, "current", view)}>Ver temporada actual</Link>
        <Link className={secondaryActionClass} href={buildSeasonHref(basePath, organizationSlug, "all", view)}>Ver histórico</Link>
      </div>
    </Card>
  );
}

export function seasonYear(season: OrganizationSeasonOption) {
  return season.startsAt?.slice(0, 4) || season.label.replace(/^Temporada /, "");
}

function segmentClass(selected: boolean) {
  return cn("inline-flex min-h-11 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold transition",
    selected ? "bg-accent font-bold text-accent-foreground" : "text-slate-200 hover:bg-slate-800 hover:text-white");
}

export function SeasonFilterLinks({ basePath, currentSeason, organizationSlug, seasons, view }: SeasonFilterLinksProps) {
  const active = seasons.find((season) => season.status === "active");
  const closed = seasons.filter((season) => season.status === "closed");
  const previous = closed.find((season) => season.id === currentSeason) ?? closed[0];

  function link(key: string, label: string, text: string) {
    const selected = currentSeason === key || (key === "current" && currentSeason === active?.id);
    return (
      <Link aria-current={selected ? "page" : undefined} aria-label={label} className={segmentClass(selected)}
        href={buildSeasonHref(basePath, organizationSlug, key, view)} prefetch={false}>
        {text}
      </Link>
    );
  }

  return (
    <nav aria-label="Filtrar temporada" className={cn(
      "col-span-2 grid w-full min-w-0 gap-1 rounded-xl border border-slate-800 bg-card p-1 sm:col-span-1 sm:max-w-md",
      previous ? "grid-cols-[1fr_1fr_1.2fr]" : "grid-cols-2 sm:max-w-xs"
    )}>
      {link("current", active?.label ?? "Temporada actual", active ? seasonYear(active) : "Actual")}
      {closed.length === 1 ? link(previous.id, previous.label, seasonYear(previous)) : null}
      {closed.length > 1 ? (
        <PreviousSeasons key={currentSeason} year={seasonYear(previous)} className={segmentClass(previous.id === currentSeason)}
          items={closed.map((season) => ({
            label: season.label, href: buildSeasonHref(basePath, organizationSlug, season.id, view), selected: currentSeason === season.id
          }))} />
      ) : null}
      {link("all", "Histórico", "Histórico")}
    </nav>
  );
}

export function SeasonToolbar({ matchCount, countNote, children, ...filter }: SeasonFilterLinksProps & {
  matchCount?: number | null;
  countNote?: string;
  children: ReactNode;
}) {
  const period = filter.currentSeason === "all" ? "Todas las temporadas"
    : selectedSeasonOption(filter.seasons, filter.currentSeason)?.label ?? "Temporada no disponible";

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 sm:gap-y-3">
      <SeasonFilterLinks {...filter} />
      <div className="col-start-2 row-start-2 justify-self-end sm:row-start-1">{children}</div>
      <div aria-live="polite" className="col-start-1 row-start-2 flex flex-wrap items-baseline gap-x-2 text-sm sm:col-span-2 sm:justify-between">
        <span className="font-semibold text-slate-100">{period}</span>
        {matchCount != null ? (
          <span className="text-xs tabular-nums text-slate-400 sm:text-sm">
            {matchCount} {matchCount === 1 ? "partido" : "partidos"}{countNote ? ` · ${countNote}` : ""}
          </span>
        ) : null}
      </div>
    </div>
  );
}
