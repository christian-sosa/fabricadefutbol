"use client";

import { Button } from "@/components/ui/button";
import { trackAnalyticsEvent } from "@/lib/analytics/client";
import { GROWTH_EVENTS } from "@/lib/growth";
import {
  buildGroupWhatsAppMessage,
  buildRankingWhatsAppMessage,
  buildWhatsAppUrlFromMessage,
  getWhatsAppShareTarget
} from "@/lib/share";

type GroupShareActionsProps = {
  groupName: string;
  groupUrl?: string;
  rankingUrl?: string;
  rankingPeriod?: string;
  source: string;
};

function openWhatsApp(message: string) {
  const target = getWhatsAppShareTarget(window.navigator.userAgent);
  window.open(
    buildWhatsAppUrlFromMessage(message, target),
    "_blank",
    "noopener,noreferrer"
  );
}

export function GroupShareActions({
  groupName,
  groupUrl,
  rankingUrl,
  rankingPeriod,
  source
}: GroupShareActionsProps) {
  if (!groupUrl && !rankingUrl) return null;
  const compactRanking = Boolean(rankingPeriod) && !groupUrl;

  return (
    <div className="flex flex-wrap gap-2">
      {rankingUrl ? (
        <Button
          onClick={() => {
            trackAnalyticsEvent(GROWTH_EVENTS.rankingShared, { source });
            openWhatsApp(buildRankingWhatsAppMessage({ groupName, rankingUrl, period: rankingPeriod }));
          }}
          aria-label="Compartir ranking"
          className={compactRanking ? "gap-1.5 border-transparent bg-transparent px-1 text-xs text-accent sm:border-slate-700 sm:bg-card sm:px-4 sm:text-sm sm:text-slate-100" : undefined}
          type="button"
          variant="secondary"
        >
          {compactRanking ? <>
            <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
              <circle cx="6" cy="12" r="3" /><circle cx="18" cy="5" r="3" /><circle cx="18" cy="19" r="3" />
              <path d="m8.5 10.5 7-4m-7 7 7 4" />
            </svg>
            <span>Compartir<span className="hidden sm:inline"> ranking</span></span>
          </> : "Compartir ranking"}
        </Button>
      ) : null}
      {groupUrl ? (
        <Button
          onClick={() => {
            trackAnalyticsEvent(GROWTH_EVENTS.groupShared, { source });
            openWhatsApp(buildGroupWhatsAppMessage({ groupName, groupUrl }));
          }}
          type="button"
          variant="ghost"
        >
          Compartir grupo
        </Button>
      ) : null}
    </div>
  );
}
