"use client";

import { useState } from "react";

import Link from "next/link";
import { TrackedLink } from "@/components/analytics/tracked-link";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { MATCH_MODALITIES, MATCH_MODALITY_LABELS, TEAM_SIZE_BY_MODALITY } from "@/lib/constants";
import { GROWTH_EVENTS } from "@/lib/growth";
import { withOrgQuery } from "@/lib/org";
import type { MatchModality } from "@/types/domain";

type FirstMatchStepsProps = {
  organizationSlug: string;
  initialModality: MatchModality;
  canWrite: boolean;
  playersCount: number;
  hasDrafts: boolean;
  hasConfirmed: boolean;
  draftId?: string;
  confirmedId?: string;
};

export function FirstMatchSteps({
  organizationSlug, initialModality, canWrite, playersCount, hasDrafts, hasConfirmed, draftId, confirmedId
}: FirstMatchStepsProps) {
  const [modality, setModality] = useState(initialModality);
  const requiredPlayers = TEAM_SIZE_BY_MODALITY[modality] * 2;
  const format = MATCH_MODALITY_LABELS[modality];
  const steps = [
    {
      title: "Cargá jugadores",
      description: playersCount === 0
        ? `Pegá tu lista de WhatsApp. Para jugar ${format} necesitás ${requiredPlayers} jugadores. Podés sumar invitados al armar el partido.`
        : `Tenés ${playersCount} de ${requiredPlayers} jugadores para ${format}. Podés sumar invitados al armar el partido.`,
      href: `/admin/players?view=new&modality=${modality}`,
      action: "cargar jugadores",
      cta: "Ir a jugadores"
    },
    {
      title: hasDrafts ? "Confirmá los equipos" : "Armá el primer partido",
      description: hasDrafts
        ? "Tu borrador está listo. Compará las opciones y elegí los equipos que van a jugar."
        : `Ya tenés los ${requiredPlayers} jugadores necesarios para ${format}. Elegí a los convocados y armá los equipos.`,
      href: draftId ? `/admin/matches/${draftId}` : hasDrafts ? "/admin/matches" : `/admin/matches/new?modality=${modality}`,
      action: hasDrafts ? "confirmar equipos" : "armar el primer partido",
      cta: "Armar partido"
    },
    {
      title: "Compartí y cargá el resultado",
      description: "Compartí los equipos por WhatsApp. Después del partido, cargá el resultado para actualizar el ranking y el historial.",
      href: confirmedId ? `/admin/matches/${confirmedId}` : "/admin/matches",
      action: "ver el partido",
      cta: "Ver partidos"
    }
  ];
  const stepIndex = hasConfirmed ? 2 : hasDrafts || playersCount >= requiredPlayers ? 1 : 0;
  const nextStep = steps[stepIndex];

  function chooseModality(value: string) {
    const selected = MATCH_MODALITIES.find((option) => option === value);
    if (!selected) return;
    setModality(selected);
    const url = new URL(window.location.href);
    url.searchParams.set("modality", selected);
    window.history.replaceState(null, "", url);
  }

  return (
    <section className="rounded-3xl border border-emerald-400/20 bg-emerald-500/10 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Tu próximo paso</p>
        {!canWrite ? <span className="text-sm font-semibold text-amber-100">Solo lectura</span> : null}
      </div>
      {!hasDrafts && !hasConfirmed ? (
        <form className="mt-3 flex flex-wrap items-center gap-2" action="/admin">
          <input name="org" type="hidden" value={organizationSlug} />
          <label className="text-sm font-semibold" htmlFor="onboarding-modality">¿Cuántos juegan?</label>
          <Select className="w-auto" id="onboarding-modality" name="modality" value={modality}
            onChange={(event) => chooseModality(event.target.value)}>
            {MATCH_MODALITIES.map((value) => <option key={value} value={value}>{MATCH_MODALITY_LABELS[value]}</option>)}
          </Select>
          <noscript><Button type="submit" variant="secondary">Aplicar modalidad</Button></noscript>
        </form>
      ) : null}
      <div aria-live="polite" aria-atomic="true">
        <h2 className="mt-3 text-2xl font-black text-white">{nextStep.title}</h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-300">{nextStep.description}</p>
      </div>
      {canWrite ? (
        <TrackedLink
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-accent px-4 py-2 text-center text-sm font-semibold text-accent-foreground sm:w-auto"
          eventName={GROWTH_EVENTS.ctaClicked}
          eventProperties={{ cta: nextStep.cta, source: "admin_onboarding" }}
          href={withOrgQuery(nextStep.href, organizationSlug)}
        >
          Continuar: {nextStep.action}
        </TrackedLink>
      ) : null}
      {canWrite && stepIndex === 0 && playersCount > 0 ? (
        <Link className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-emerald-300 underline" href={withOrgQuery(`/admin/matches/new?modality=${modality}`, organizationSlug)}>
          Completar con invitados
        </Link>
      ) : null}
      <ol aria-label="Progreso del primer partido" className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((step, index) => (
          <li aria-current={index === stepIndex ? "step" : undefined} className="flex items-start justify-between gap-3 border-t border-slate-700 pt-3" key={step.title}>
            <p className="text-sm font-semibold text-white">{index + 1}. {step.title}</p>
            <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${index === stepIndex ? "bg-accent text-accent-foreground" : index < stepIndex ? "bg-emerald-500/15 text-emerald-200" : "bg-slate-800 text-slate-300"}`}>
              {index === stepIndex ? "En curso" : index < stepIndex ? "Listo" : "Pendiente"}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
