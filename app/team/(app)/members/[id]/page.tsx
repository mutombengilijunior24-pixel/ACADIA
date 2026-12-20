import Link from "next/link";
import { notFound } from "next/navigation";

import {
  BLOCKER_PRIORITY_LABELS,
  HEALTH_LABELS,
  MISSION_STATUS_LABELS,
  ROLE_LABELS,
  TASK_STATUS_LABELS,
  healthTone,
  missionStatusTone,
  priorityTone,
  taskStatusTone,
} from "@/components/team/labels";
import NewTaskForm from "@/components/team/NewTaskForm";
import Scorecard from "@/components/team/Scorecard";
import { Empty, PageHeader, Panel, Pill, ProgressBar } from "@/components/team/ui";
import { requireSession } from "@/lib/team/auth";
import { dateToDayKey, formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { TeamError } from "@/lib/team/errors";
import { formatPercent } from "@/lib/team/formulas";
import { listGoals } from "@/lib/team/services/goals";
import { getMemberProfile, weekWindow } from "@/lib/team/services/members";
import { listTasksOfMember } from "@/lib/team/services/tasks";

export const metadata = { title: "Membre — ACADIA Team OS" };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const { id } = await params;

  const rethrow = (error: unknown): never => {
    if (error instanceof TeamError && error.code === "NOT_FOUND") notFound();
    throw error;
  };

  const profile = await getMemberProfile(db, actor, id, org).catch(rethrow);
  const [tasks, goals] = await Promise.all([
    listTasksOfMember(db, actor, id, weekWindow(org)).catch(rethrow),
    listGoals(db, actor, org, { activeOnly: true, ownerId: id }),
  ]);
  const { member } = profile;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/team/members" className="text-blue-600 hover:underline">
          ← Équipe
        </Link>
      </p>
      <PageHeader
        title={member.name}
        subtitle={`${ROLE_LABELS[member.role]}${member.memberships.length ? ` · ${member.memberships.map((m) => m.team.name).join(", ")}` : ""}`}
        action={
          profile.canManage ? (
            <NewTaskForm selfId={actor.id} assignees={[{ id: member.id, name: member.name }]} goals={goals.map(({ id: goalId, title }) => ({ id: goalId, title }))} missions={profile.missions.map(({ id: missionId, title }) => ({ id: missionId, title }))} />
          ) : null
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Scorecard — semaine" className="lg:col-span-2">
          <Scorecard score={profile.score} />
          <p className="mt-2 text-xs text-slate-500">Aide à la conversation et au pilotage. Aucune décision RH ne se prend sur ce seul score.</p>
        </Panel>
        <Panel title="Blocages ouverts">
          {profile.blockers.length === 0 ? <Empty>Aucun blocage.</Empty> : null}
          <ul className="space-y-2 text-sm">
            {profile.blockers.map((blocker) => (
              <li key={blocker.id}>
                <Pill tone={priorityTone(blocker.priority)}>{BLOCKER_PRIORITY_LABELS[blocker.priority]}</Pill> {blocker.title}
                <p className="text-xs text-slate-500">
                  {blocker.reporter.name} → {blocker.responsible?.name ?? "à désigner"}
                </p>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Tâches de la semaine" className="lg:col-span-2">
          {tasks.length === 0 ? <Empty>Aucune tâche.</Empty> : null}
          <ul className="divide-y divide-slate-100">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{task.title}</p>
                  <p className="text-xs text-slate-500">
                    {task.periodKey ?? (task.dueAt ? formatShortDateFr(task.dueAt, org.timezone) : "ponctuelle")}
                    {task.kind === "COUNTER" ? ` · ${task.progress}/${task.target}` : ""}
                    {task.actualOutput ? ` · output : ${task.actualOutput}` : ""}
                    {task.actualOutcome ? ` · outcome : ${task.actualOutcome}` : ""}
                  </p>
                </div>
                <Pill tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Pill>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-4">
          <Panel title="Objectifs">
            {goals.length === 0 ? <Empty>Aucun objectif individuel.</Empty> : null}
            <ul className="space-y-3 text-sm">
              {goals.map((goal) => (
                <li key={goal.id}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{goal.title}</span>
                    <Pill tone={healthTone(goal.health)}>{HEALTH_LABELS[goal.health]}</Pill>
                  </div>
                  <ProgressBar value={goal.progress} tone={healthTone(goal.health)} label={goal.title} />
                  <p className="text-xs text-slate-500">{formatPercent(goal.progress)}</p>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Missions">
            {profile.missions.length === 0 ? <Empty>Aucune mission.</Empty> : null}
            <ul className="space-y-2 text-sm">
              {profile.missions.map((mission) => (
                <li key={mission.id} className="flex items-center justify-between gap-2">
                  <Link href={`/team/missions/${mission.id}`} className="truncate text-blue-600 hover:underline">
                    {mission.title}
                  </Link>
                  <Pill tone={missionStatusTone(mission.status)}>{MISSION_STATUS_LABELS[mission.status]}</Pill>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Derniers daily reports">
            {profile.reports.length === 0 ? <Empty>Aucun rapport.</Empty> : null}
            <ul className="space-y-2 text-sm">
              {profile.reports.map((report) => (
                <li key={report.id}>
                  <p className="font-medium">{formatShortDateFr(dateToDayKey(report.date))}</p>
                  <p className="text-slate-600">{report.todayPriority ?? report.yesterdayResult ?? "—"}</p>
                  {report.blocker ? <p className="text-red-700">Blocage : {report.blocker}</p> : null}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
