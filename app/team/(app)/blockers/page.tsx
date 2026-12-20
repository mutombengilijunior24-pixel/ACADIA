import Link from "next/link";

import { BlockerActions, CreateBlockerForm } from "@/components/team/BlockerForms";
import { BLOCKER_PRIORITY_LABELS, ROLE_LABELS, priorityTone } from "@/components/team/labels";
import { Empty, PageHeader, Pill, Tabs } from "@/components/team/ui";
import { requireSession } from "@/lib/team/auth";
import { formatAge, formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { isCeo, leadsAnyOf } from "@/lib/team/rbac";
import { listBlockers } from "@/lib/team/services/blockers";
import { listDirectory } from "@/lib/team/services/members";
import { listMissions } from "@/lib/team/services/missions";
import { blockerFilterSchema } from "@/lib/team/validation";

export const metadata = { title: "Blocages — ACADIA Team OS" };

const FILTERS = [
  { key: "OPEN", label: "Ouverts", query: "status=OPEN" },
  { key: "CRITICAL", label: "Critiques", query: "status=OPEN&priority=CRITICAL" },
  { key: "HIGH", label: "Hauts", query: "status=OPEN&priority=HIGH" },
  { key: "NORMAL", label: "Normaux", query: "status=OPEN&priority=NORMAL" },
  { key: "RESOLVED", label: "Résolus", query: "status=RESOLVED" },
];

export default async function BlockersPage({ searchParams }: { searchParams: Promise<{ status?: string; priority?: string }> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const raw = await searchParams;
  const filter = blockerFilterSchema.catch({}).parse({ status: raw.status ?? "OPEN", priority: raw.priority });
  const now = new Date();

  const [blockers, directory, missions] = await Promise.all([
    listBlockers(db, actor, filter),
    listDirectory(db),
    listMissions(db, actor, "mine", org),
  ]);
  const reporters = await db.teamMember.findMany({
    where: { memberId: { in: [...new Set(blockers.map((blocker) => blocker.reporterId))] } },
    select: { memberId: true, teamId: true },
  });

  const teamsOf = (memberId: string) => reporters.filter((row) => row.memberId === memberId).map((row) => row.teamId);
  const active = filter.status === "RESOLVED" ? "RESOLVED" : (filter.priority ?? "OPEN");
  const people = directory.map(({ id, name }) => ({ id, name }));

  return (
    <>
      <PageHeader
        title="Blocages"
        subtitle="Qui est bloqué, pourquoi, depuis combien de temps, et qui doit agir."
        action={<CreateBlockerForm people={people.filter((person) => person.id !== actor.id)} missions={missions.map(({ id, title }) => ({ id, title }))} />}
      />
      <Tabs active={active} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: `/team/blockers?${item.query}` }))} />

      {blockers.length === 0 ? <Empty>Aucun blocage dans cette vue.</Empty> : null}

      <ul className="space-y-3">
        {blockers.map((blocker) => {
          const reporterTeams = teamsOf(blocker.reporterId);
          const manages = isCeo(actor) || leadsAnyOf(actor, reporterTeams);
          const canResolve = manages || blocker.responsibleId === actor.id || blocker.reporterId === actor.id;
          return (
            <li
              key={blocker.id}
              className={`rounded-2xl border bg-white p-4 shadow-sm ${blocker.priority === "CRITICAL" && blocker.status === "OPEN" ? "border-red-200" : "border-slate-200"}`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Pill tone={priorityTone(blocker.priority)}>{BLOCKER_PRIORITY_LABELS[blocker.priority]}</Pill>
                {blocker.status === "RESOLVED" ? <Pill tone="green">Résolu</Pill> : <Pill tone="neutral">Depuis {formatAge(blocker.createdAt, now)}</Pill>}
                {blocker.deadline && blocker.status === "OPEN" ? <Pill>Avant le {formatShortDateFr(blocker.deadline)}</Pill> : null}
              </div>
              <p className="mt-2 font-semibold text-slate-900">{blocker.title}</p>
              {blocker.description ? <p className="text-sm text-slate-600">{blocker.description}</p> : null}
              <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-xs text-slate-500">Bloqué</dt>
                  <dd className="font-medium">
                    {blocker.reporter.name} <span className="text-slate-500">({ROLE_LABELS[blocker.reporter.role]})</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Doit agir</dt>
                  <dd className={blocker.responsible ? "font-medium" : "font-medium text-orange-600"}>{blocker.responsible?.name ?? "À désigner"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Mission</dt>
                  <dd>
                    {blocker.mission ? (
                      <Link href={`/team/missions/${blocker.mission.id}`} className="text-blue-600 hover:underline">
                        {blocker.mission.title}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Tâche</dt>
                  <dd className="truncate">{blocker.task?.title ?? "—"}</dd>
                </div>
              </dl>
              {blocker.resolution ? <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-800">Résolution : {blocker.resolution}</p> : null}
              <BlockerActions
                blockerId={blocker.id}
                status={blocker.status}
                canResolve={canResolve}
                canAssign={manages}
                responsibleId={blocker.responsibleId}
                people={people}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
