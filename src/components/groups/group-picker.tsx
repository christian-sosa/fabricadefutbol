import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import { Card } from "@/components/ui/card";

type Group = { id: string; slug: string; name: string };

export function GroupPicker({ title, basePath, unavailable, organizations, quickOrganizations }: {
  title: string;
  basePath: string;
  unavailable: boolean;
  organizations: Group[];
  quickOrganizations: Group[];
}) {
  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-black text-slate-100">{title}</h1>
      <Card className="space-y-4 p-5">
        {unavailable ? (
          <p className="text-sm text-amber-200" role="status">No encontramos este grupo. Revisá el enlace o elegí otro grupo.</p>
        ) : null}
        <OrganizationSwitcher basePath={basePath} label="Elegí tu grupo" organizations={organizations} quickOrganizations={quickOrganizations} />
        <p className="text-sm text-slate-400">Si tu grupo no aparece en la lista, pedile el enlace al organizador.</p>
      </Card>
    </section>
  );
}
