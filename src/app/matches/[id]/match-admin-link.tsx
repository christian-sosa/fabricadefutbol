import Link from "next/link";
import { withOrgQuery } from "@/lib/org";

export function MatchAdminLink({ matchId, organizationKey }: { matchId: string; organizationKey: string }) {
  return (
    <Link
      className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-600 px-3 text-sm font-semibold text-slate-100 hover:border-emerald-400 sm:w-auto"
      href={withOrgQuery(`/admin/matches/${matchId}/lineup`, organizationKey)}
      prefetch={false}
    >
      Cambiar convocados
    </Link>
  );
}
