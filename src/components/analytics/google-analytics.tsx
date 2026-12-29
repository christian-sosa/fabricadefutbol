"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getGoogleAnalyticsMeasurementId } from "@/lib/env";
import { getGooglePageContext, initializeGoogleAnalytics, trackGoogleAnalyticsEvent } from "@/lib/analytics/google";
import { GOOGLE_OUTCOME_COOKIE, parseGoogleOutcome } from "@/lib/analytics/google-outcome";
import { GOOGLE_CONSENT_STORAGE, applyGoogleAnalyticsConsent, getGoogleAnalyticsConsent, setGoogleAnalyticsConsent, subscribeGoogleAnalyticsConsent } from "@/lib/analytics/google-consent";

// Hide an already answered prompt before the first paint. Storage failures leave both choices available.
// This reads the same preference as the store and never initializes tracking.
const hideAnsweredNotice = `try {
  if (["accepted","denied"].includes(localStorage.getItem(${JSON.stringify(GOOGLE_CONSENT_STORAGE)}))) {
    document.currentScript.parentElement.hidden = true;
  }
} catch {}`;

export function GoogleAnalytics() {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);
  const measurementId = getGoogleAnalyticsMeasurementId();
  const consent = useSyncExternalStore(subscribeGoogleAnalyticsConsent, getGoogleAnalyticsConsent, () => undefined);
  useEffect(() => {
    if (!measurementId || consent === undefined) return;
    const measurablePage = getGooglePageContext(window.location.href);
    applyGoogleAnalyticsConsent(measurablePage ? consent : null);
    if (consent !== "accepted") {
      // Outcomes that happened before acceptance are discarded, never replayed later.
      document.cookie = `${GOOGLE_OUTCOME_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
      lastPath.current = null;
      return;
    }
    if (!measurablePage || !initializeGoogleAnalytics()) return;
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      trackGoogleAnalyticsEvent("page_view");
    }
    const cookie = document.cookie.split("; ").find((entry) => entry.startsWith(`${GOOGLE_OUTCOME_COOKIE}=`));
    const outcome = parseGoogleOutcome(cookie?.slice(GOOGLE_OUTCOME_COOKIE.length + 1));
    if (outcome) {
      trackGoogleAnalyticsEvent(outcome.eventName, {}, outcome.outcomeId);
      document.cookie = `${GOOGLE_OUTCOME_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    }
  }, [measurementId, pathname, consent]);
  if (!measurementId || !getGooglePageContext(`https://local.invalid${pathname}`)) return null;
  if (!consent) return (
    <aside aria-label="Medición de visitas" className="border-b border-slate-700 bg-slate-900" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: hideAnsweredNotice }} />
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-5">
        <p className="text-sm leading-5 text-slate-200">
          ¿Nos permitís medir visitas y acciones para mejorar el sitio? Es opcional y sin anuncios.{" "}
          <a className="font-semibold text-accent underline" href="/privacy">Ver privacidad</a>
        </p>
        <div className="flex shrink-0 gap-2 text-sm font-semibold">
          <button className="min-h-11 grow rounded-lg bg-accent px-2 py-2 text-accent-foreground sm:px-4" onClick={() => setGoogleAnalyticsConsent("accepted")} type="button">Aceptar medición</button>
          <button className="min-h-11 grow rounded-lg border border-slate-500 px-2 py-2 text-slate-100 sm:px-4" onClick={() => setGoogleAnalyticsConsent("denied")} type="button">No aceptar</button>
        </div>
      </div>
    </aside>
  );
  const preferences = pathname === "/privacy" ? <div className="mx-auto max-w-6xl px-4 pt-3"><button className="min-h-11 text-sm font-semibold text-accent underline" onClick={() => setGoogleAnalyticsConsent(null)} type="button">Cambiar preferencia de medición</button></div> : null;
  if (consent !== "accepted") return preferences;
  return <>{preferences}<Script id="fdf-google-tag" src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`} strategy="lazyOnload" /></>;
}
