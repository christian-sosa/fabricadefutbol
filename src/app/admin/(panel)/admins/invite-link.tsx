"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MATCH_TIME_ZONE } from "@/lib/match-datetime";

const expiry = new Intl.DateTimeFormat("es-AR", {
  timeZone: MATCH_TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

export function AdminInviteLink({ url, expiresAt }: { url: string; expiresAt: string | null }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const deadline = expiresAt ? Date.parse(expiresAt) : NaN;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {expiresAt && Number.isFinite(deadline) ? (
        <p className="text-xs text-slate-300">Vence el <time dateTime={expiresAt}>{expiry.format(deadline)}</time> (hora argentina).</p>
      ) : null}
      <Button type="button" variant="secondary" onClick={copyLink}>Copiar enlace</Button>
      {copied !== null ? (
        <p className="text-sm text-slate-200" role="status">{copied ? "Enlace copiado." : "Copiá el enlace seleccionado."}</p>
      ) : null}
      {copied === false ? (
        <input
          aria-label="Enlace para copiar"
          className="w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          readOnly value={url}
          ref={(field) => { if (field) { field.focus(); field.select(); } }}
        />
      ) : null}
    </div>
  );
}
