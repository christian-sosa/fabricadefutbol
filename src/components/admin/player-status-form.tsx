"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { ActionForm } from "@/components/ui/action-form";
import type { FormActionResult } from "@/lib/form-action-result";
import { organizationQueryKeys } from "@/lib/query/keys";

export function PlayerStatusForm({ action, children, confirmMessage, organizationId, playerId }: {
  action: (data: FormData) => Promise<FormActionResult>;
  children: ReactNode;
  confirmMessage?: string;
  organizationId: string;
  playerId: string;
}) {
  const queryClient = useQueryClient();

  async function saveStatus(data: FormData) {
    try {
      return await action(data);
    } finally {
      // Successful Server Actions redirect by throwing. Refresh previously visited
      // rankings too, before that redirect reaches Next's navigation boundary.
      await queryClient.invalidateQueries({
        queryKey: organizationQueryKeys.byId(organizationId),
        refetchType: "all"
      });
    }
  }

  return (
    <ActionForm
      action={saveStatus}
      className="flex min-w-0 flex-wrap items-center gap-2"
      onSubmit={(event) => {
        // The roster guard blocks submissions with unsaved edits in the capture phase.
        if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      <input name="organizationId" type="hidden" value={organizationId} />
      <input name="playerId" type="hidden" value={playerId} />
      {children}
    </ActionForm>
  );
}
