"use client";

import { useQueryClient } from "@tanstack/react-query";

import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { organizationQueryKeys } from "@/lib/query/keys";

export function DeleteMatchForm({ action, confirmMessage, organizationId }: {
  action: () => Promise<void>;
  confirmMessage: string;
  organizationId: string;
}) {
  const queryClient = useQueryClient();
  return (
    <form
      action={action}
      className="mt-4"
      onSubmit={() => {
        // Al volver al ranking o historial se usará la respuesta nueva del servidor.
        queryClient.removeQueries({ queryKey: organizationQueryKeys.byId(organizationId), type: "inactive" });
      }}
    >
      <ConfirmSubmitButton confirmMessage={confirmMessage} label="Borrar partido" />
    </form>
  );
}
