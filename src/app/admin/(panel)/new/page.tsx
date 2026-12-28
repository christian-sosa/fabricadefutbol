import Link from "next/link";
import { randomUUID } from "node:crypto";

import { createOrganizationFormAction } from "@/app/admin/(panel)/form-actions";
import { ActionForm } from "@/components/ui/action-form";
import { TrackedButton } from "@/components/analytics/tracked-button";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { Card, CardDescription } from "@/components/ui/card";
import { GroupNameField } from "@/components/admin/group-name-field";
import {
  getAdminOrganizationContext,
  getAdminOrganizationCreationAccess
} from "@/lib/auth/admin";
import { GROWTH_EVENTS } from "@/lib/growth";
import { withOrgQuery } from "@/lib/org";

export default async function NewOrganizationPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; error?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { admin, organizations, selectedOrganization } = await getAdminOrganizationContext(
    resolvedSearchParams.org
  );
  const creationAccess = await getAdminOrganizationCreationAccess(admin);
  const organizationId = randomUUID();

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white">
              {organizations.length ? "Nuevo grupo" : "Creá tu primer grupo"}
            </h1>
          </div>
          <Link
            className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-300 underline underline-offset-4"
            href={withOrgQuery("/admin", selectedOrganization?.slug)}
          >
            Volver
          </Link>
        </div>
        {creationAccess.canCreateOrganization ? (
          <CardDescription className="mt-2 max-w-xl text-slate-300">
            Creá el grupo gratis y después pegá la lista de WhatsApp. Los jugadores no necesitan registrarse.
          </CardDescription>
        ) : null}

        {!creationAccess.canCreateOrganization && organizations.length > 1 ? (
          <div className="mt-4">
            <OrganizationSwitcher
              basePath="/admin/new"
              currentOrganizationSlug={selectedOrganization?.slug}
              label="Grupo de referencia"
              organizations={organizations}
            />
          </div>
        ) : null}

        <ActionForm
          action={createOrganizationFormAction}
          className="mt-5 max-w-xl space-y-4"
        >
          <input name="organizationId" type="hidden" value={organizationId} />
          <GroupNameField disabled={!creationAccess.canCreateOrganization} label="Nombre del nuevo grupo" />
          <TrackedButton
            className="w-full sm:w-auto"
            disabled={!creationAccess.canCreateOrganization}
            eventName={GROWTH_EVENTS.ctaClicked}
            eventProperties={{
              cta: "create_group_submit",
              source: "admin_new_group"
            }}
            type="submit"
            pendingLabel="Creando grupo…"
          >
            Crear grupo
          </TrackedButton>
        </ActionForm>

        {!creationAccess.canCreateOrganization ? (
          <div><p className="mt-2 text-xs font-semibold text-amber-300">
            {creationAccess.reason ??
              "Si querés sumar otro grupo, escribinos y lo habilitamos manualmente."}
          </p><Link className="mt-3 inline-block text-sm font-semibold text-emerald-300 underline" href="/feedback?intent=multiple_groups">Solicitar otro grupo</Link></div>
        ) : null}
        {resolvedSearchParams.error ? (
          <p className="mt-3 text-sm font-semibold text-amber-200" role="alert">{resolvedSearchParams.error}</p>
        ) : null}
      </Card>
    </div>
  );
}
