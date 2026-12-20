import Link from "next/link";

import { MISSION_STATUS_LABELS, missionStatusTone } from "@/components/team/labels";
import { CreateMissionForm } from "@/components/team/MissionForms";
import { Empty, PageHeader, Pill, ProgressBar, Tabs } from "@/components/team/ui";
import { requireSession } from "@/lib/team/auth";
import { formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { canCreateMission } from "@/lib/team/rbac";
import { listGoals } from "@/lib/team/services/goals";
import { listKpiDefinitions } from "@/lib/team/services/kpis";
import { listAssignableMembers } from "@/lib/team/services/members";
import { listMissions } from "@/lib/team/services/missions";
import { missionFilterSchema } from "@/lib/team/validation";

export const metadata = { title: "Missions — ACADIA Team OS" };

const FILTERS = [
  { key: "all", label: "Toutes" },
  { key: "mine", label: "Mes missions" },
  { key: "ACTIVE", label: "Actives" },
  { key: "AT_RISK", label: "À risque" },
  { key: "BLOCKED", label: "Bloquées" },
  { key: "COMPLETED", label: "Terminées" },
];

export default async function MissionsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const filter = missionFilterSchema.parse((await searchParams).filter);
  const creator = canCreateMission(actor);

  const [missions, goals, kpis, people] = await Promise.all([
    listMissions(db, actor, filter, org),
    creator ? listGoals(db, actor, org, { activeOnly: true }) : Promise.resolve([]),
    creator ? listKpiDefinitions(db) : Promise.resolve([]),
    creator ? listAssignableMembers(db, actor) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title="Missions" subtitle="Objectif → responsable → contributeurs → KPI → résultat" />
      <Tabs
        active={filter}
        items={FILTERS.map((item) => ({ ...item, href: item.key === "all" ? "/team/missions" : `/team/missions?filter=${item.key}` }))}
      />
      {creator ? (
        <CreateMissionForm
          selfId={actor.id}
          people={people.map(({ id, name }) => ({ id, name }))}
          goals={goals.map(({ id, title }) => ({ id, title }))}
          kpis={kpis.map(({ key, name }) => ({ key, name }))}
        />
      ) : null}

      {missions.length === 0 ? <Empty>Aucune mission dans cette vue.</Empty> : null}

      <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {missions.map((mission) => (
          <li key={mission.id} className="min-w-0">
            <Link
              href={`/team/missions/${mission.id}`}
              className="block h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Pill tone={missionStatusTone(mission.status)}>{MISSION_STATUS_LABELS[mission.status]}</Pill>
                {mission.openBlockers > 0 ? <Pill tone="red">{mission.openBlockers} blocage(s)</Pill> : null}
              </div>
              <p className="mt-2 font-semibold text-slate-900">{mission.title}</p>
              <p className="line-clamp-2 text-sm text-slate-500">{mission.objective}</p>
              <div className="mt-3 flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-slate-800">
                  {mission.targetValue ? `${formatNumber(mission.value)} / ${formatNumber(mission.targetValue)}` : `${mission.tasksCompleted} / ${mission.tasksTotal} tâches`}
                </span>
                <span className="text-slate-600">{formatPercent(mission.progress)}</span>
              </div>
              <ProgressBar value={mission.progress} tone={missionStatusTone(mission.status) === "neutral" ? "blue" : missionStatusTone(mission.status)} label={mission.title} />
              <p className="mt-2 truncate text-xs text-slate-500">
                {mission.owner.name}
                {mission.deadline ? ` · échéance ${formatShortDateFr(mission.deadline)}` : ""}
                {mission.goal ? ` · ${mission.goal.title}` : ""}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
