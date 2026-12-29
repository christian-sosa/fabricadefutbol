import { PublicGroupProvider } from "@/components/groups/active-public-group";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PrivateTelemetry } from "@/components/analytics/private-telemetry";

import "@/app/globals.css";
import { GrowthEventTracker } from "@/components/analytics/growth-event-tracker";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { shouldRenderSpeedInsights } from "@/lib/env";
import { getPublicAppUrl } from "@/lib/public-url";
import { HOME_DESCRIPTION, HOME_TITLE, SITE_NAME } from "@/lib/seo";

const APP_URL = getPublicAppUrl();

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: `${HOME_TITLE} — ${SITE_NAME}`,
    template: `%s — ${SITE_NAME}`
  },
  description: HOME_DESCRIPTION,
  applicationName: "Fábrica de Fútbol",
  keywords: [
    "fútbol",
    "amigos",
    "partidos",
    "equipos",
    "ranking",
    "estadísticas",
    "convocatoria"
  ],
  authors: [{ name: "Fábrica de Fútbol" }],
  alternates: {
    canonical: "./"
  },
  robots: {
    index: true,
    follow: true
  },
  openGraph: {
    type: "website",
    locale: "es_AR",
    url: APP_URL,
    siteName: "Fábrica de Fútbol",
    title: `${HOME_TITLE} — ${SITE_NAME}`,
    description: HOME_DESCRIPTION
  },
  twitter: {
    card: "summary_large_image",
    title: `${HOME_TITLE} — ${SITE_NAME}`,
    description: HOME_DESCRIPTION
  },
  icons: {
    icon: [
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" }
    ],
    shortcut: "/favicon-32x32.png",
    apple: "/apple-touch-icon.png"
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const speedInsightsEnabled = shouldRenderSpeedInsights();

  return (
    <html lang="es">
      <body>
        <a className="skip-link" href="#contenido-principal">
          Saltar al contenido
        </a>
        <PublicGroupProvider>
          <Suspense fallback={<div className="sticky top-0 z-30 h-[57px] border-b border-slate-800 bg-slate-950/85" />}>
            <SiteHeader initialIsAuthenticated={false} />
          </Suspense>
          <PrivateTelemetry speedInsightsEnabled={speedInsightsEnabled} />
          <main className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-6 md:py-8 lg:scroll-mt-44" id="contenido-principal" tabIndex={-1}>
            {children}
          </main>
        </PublicGroupProvider>
        <Suspense fallback={<div className="h-[280px] border-t border-slate-800 bg-slate-950/80" />}>
          <SiteFooter />
        </Suspense>
        <Suspense fallback={null}>
          <GrowthEventTracker />
        </Suspense>
      </body>
    </html>
  );
}
