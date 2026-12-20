import Link from "next/link";
import { redirect } from "next/navigation";

import { ROLE_LABELS } from "@/components/team/labels";
import Scorecard from "@/components/team/Scorecard";
import { Empty, PageHeader, Panel, Pill } from "@/components/team/ui";
import { requireSession } from "@/lib/team/auth";
import { formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { canSeeTeamPage } from "@/lib/team/rbac";
import { listTeamOverview } from "@/lib/team/services/members";

export const metadata = { title: "Équipe — ACADIA Team OS" };

export default async function MembersPage() {
  const session = await requireSession();
  const { actor, org } = session;
  if (!canSeeTeamPage(actor)) redirect("/team/today");

  const { rows, total } = await listTeamOverview(getDb(), actor, org);

  return (
    <>
      <PageHeader title="Équipe" subtitle="Semaine en cours · tâches arrivées à échéance. Le score sert la conversation, pas la sanction." />
      <Panel title="Ensemble" className="mb-5">
        <Scorecard score={total} />
      </Panel>
      {rows.length === 0 ? <Empty>Aucun membre visible.</Empty> : null}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((row) => (
          <li key={row.id} className="min-w-0">
            <Link
              href={`/team/members/${row.id}`}
              className="block h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{row.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {ROLE_LABELS[row.role]}
                    {row.teams.length ? ` · ${row.teams.map((team) => `${team.name}${team.isLead ? " (lead)" : ""}`).join(", ")}` : ""}
                  </p>
                </div>
                {row.openBlockers > 0 ? <Pill tone="red">{row.openBlockers} blocage(s)</Pill> : null}
              </div>
              <div className="mt-3">
                <Scorecard score={row.score} compact />
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {row.missions} mission(s) active(s) · dernier report :{" "}
                <span className={row.lastReport === org.today ? "text-emerald-700" : "text-orange-600"}>
                  {row.lastReport ? formatShortDateFr(row.lastReport) : "jamais"}
                </span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
