"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { trackAnalyticsEvent } from "@/lib/analytics/client";
import { GROWTH_EVENTS } from "@/lib/growth";
import { buildMatchWhatsAppMessage, buildWhatsAppUrlFromMessage, getWhatsAppShareTarget, type MatchWhatsAppShareParams } from "@/lib/share";

type WhatsAppShareButtonProps = MatchWhatsAppShareParams & {
  className?: string;
  disabled?: boolean;
  describedBy?: string;
  source?: "admin_match_detail" | "match_detail";
};

export function WhatsAppShareButton({
  className,
  disabled,
  describedBy,
  source = "match_detail",
  ...params
}: WhatsAppShareButtonProps) {
  const message = buildMatchWhatsAppMessage(params);
  const [copied, setCopied] = useState<{ message: string; ok: boolean }>();
  const currentCopy = !disabled && copied?.message === message ? copied : undefined;
  const handleClick = () => {
    const target = getWhatsAppShareTarget(window.navigator.userAgent);
    trackAnalyticsEvent(GROWTH_EVENTS.matchShared, { source });
    window.open(buildWhatsAppUrlFromMessage(message, target), "_blank", "noopener,noreferrer");
  };
  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied({ message, ok: true });
    } catch {
      setCopied({ message, ok: false });
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Button aria-describedby={describedBy} disabled={disabled} className={className} onClick={handleClick}>
        Compartir en WhatsApp
      </Button>
      <Button aria-describedby={describedBy} disabled={disabled} className={className} onClick={copyMessage} variant="secondary">
        Copiar mensaje
      </Button>
      {!disabled ? (
        <details className="w-full min-w-0 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-emerald-300">Vista previa del mensaje</summary>
          <p aria-label="Texto para WhatsApp" className="max-w-prose whitespace-pre-line rounded-lg border border-slate-700 bg-slate-950 p-3 text-left leading-relaxed text-slate-200 [overflow-wrap:anywhere]">{message}</p>
        </details>
      ) : null}
      {currentCopy ? <p className="w-full text-sm text-slate-200" role="status">
        {currentCopy.ok ? "Mensaje copiado." : "No se pudo copiar automáticamente. Copiá el texto seleccionado."}
      </p> : null}
      {currentCopy && !currentCopy.ok ? <textarea className="w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"
        aria-label="Mensaje para copiar" rows={6} readOnly value={message}
        ref={(field) => { if (field) { field.focus(); field.select(); } }} /> : null}
    </div>
  );
}
