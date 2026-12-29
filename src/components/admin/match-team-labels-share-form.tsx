"use client";

import { useId, useState } from "react";
import { useFormStatus } from "react-dom";

import { WhatsAppShareButton } from "@/components/matches/whatsapp-share-button";
import { Input } from "@/components/ui/input";
import { ActionForm } from "@/components/ui/action-form";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { formActionResult } from "@/lib/form-action-result";
import type { MatchWhatsAppShareParams } from "@/lib/share";
import { DEFAULT_TEAM_A_LABEL, DEFAULT_TEAM_B_LABEL, normalizeTeamLabel, TEAM_LABEL_MAX_LENGTH } from "@/lib/team-labels";

type MatchTeamLabelsShareFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  canShare: boolean;
  initialTeamALabel: string | null;
  initialTeamBLabel: string | null;
  matchUrl: string;
  scheduledAt?: string;
  location?: string | null;
  substitutes?: MatchWhatsAppShareParams["substitutes"];
};

function MatchTeamLabelsFields({
  canShare,
  initialTeamALabel,
  initialTeamBLabel,
  matchUrl,
  scheduledAt,
  location,
  substitutes
}: Omit<MatchTeamLabelsShareFormProps, "action">) {
  const { pending } = useFormStatus();
  const [teamALabel, setTeamALabel] = useState(initialTeamALabel ?? "");
  const [teamBLabel, setTeamBLabel] = useState(initialTeamBLabel ?? "");
  const helpId = useId();
  const savedTeamA = normalizeTeamLabel(initialTeamALabel) ?? DEFAULT_TEAM_A_LABEL;
  const savedTeamB = normalizeTeamLabel(initialTeamBLabel) ?? DEFAULT_TEAM_B_LABEL;
  const dirty = (normalizeTeamLabel(teamALabel) ?? DEFAULT_TEAM_A_LABEL) !== savedTeamA ||
    (normalizeTeamLabel(teamBLabel) ?? DEFAULT_TEAM_B_LABEL) !== savedTeamB;

  return (
    <>
      <div>
        <label className="mb-1 block text-sm font-semibold text-slate-200" htmlFor="teamALabel">
          Nombre del primer equipo
        </label>
        <Input
          disabled={pending}
          id="teamALabel"
          maxLength={TEAM_LABEL_MAX_LENGTH}
          name="teamALabel"
          onChange={(event) => setTeamALabel(event.target.value)}
          placeholder={DEFAULT_TEAM_A_LABEL}
          value={teamALabel}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-slate-200" htmlFor="teamBLabel">
          Nombre del segundo equipo
        </label>
        <Input
          disabled={pending}
          id="teamBLabel"
          maxLength={TEAM_LABEL_MAX_LENGTH}
          name="teamBLabel"
          onChange={(event) => setTeamBLabel(event.target.value)}
          placeholder={DEFAULT_TEAM_B_LABEL}
          value={teamBLabel}
        />
      </div>
      <p className="text-sm text-slate-300 md:col-span-2" id={helpId} role="status">
        {pending ? "Guardando nombres. Esperá a que termine para editar o compartir." : dirty ? "Tenés cambios sin guardar. Guardá los nombres antes de compartir para que el mensaje y el enlace coincidan." : "El enlace y el mensaje usan los nombres guardados."}
      </p>
      <div className="flex flex-wrap items-end gap-2 md:col-span-2">
        <FormSubmitButton disabled={!dirty} pendingLabel="Guardando nombres…" variant="secondary">
          Guardar nombres
        </FormSubmitButton>
        {canShare ? (
          <WhatsAppShareButton
            describedBy={helpId}
            disabled={pending || dirty}
            source="admin_match_detail"
            matchUrl={matchUrl}
            scheduledAt={scheduledAt}
            location={location}
            teamAName={savedTeamA}
            teamBName={savedTeamB}
            substitutes={substitutes}
          />
        ) : null}
      </div>
    </>
  );
}

export function MatchTeamLabelsShareForm({ action, ...props }: MatchTeamLabelsShareFormProps) {
  const saveLabels = (data: FormData) => formActionResult(
    async (values) => { await action(values); },
    data,
    new URL(props.matchUrl).pathname.replace(/^\/matches\//, "/admin/matches/")
  );

  return <ActionForm action={saveLabels} className="mt-4 grid gap-3 md:grid-cols-2">
    <MatchTeamLabelsFields {...props} />
  </ActionForm>;
}
