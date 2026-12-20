import Link from "next/link";
import { notFound } from "next/navigation";

import EvidenceValidateButton from "@/components/team/EvidenceValidateButton";
import {
  BLOCKER_PRIORITY_LABELS,
  EVIDENCE_LABELS,
  MISSION_STATUS_LABELS,
  ROLE_LABELS,
  TASK_STATUS_LABELS,
  missionStatusTone,
  priorityTone,
  taskStatusTone,
} from "@/components/team/labels";
import { AddMissionMember, MilestoneToggle, MissionControls } from "@/components/team/MissionForms";
import NewTaskForm from "@/components/team/NewTaskForm";
import { Empty, PageHeader, Panel, Pill, ProgressBar } from "@/components/team/ui";
import { requireSession } from "@/lib/team/auth";
import { formatAge, formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { TeamError } from "@/lib/team/errors";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { listAssignableMembers } from "@/lib/team/services/members";
import { getMission } from "@/lib/team/services/missions";

export const metadata = { title: "Mission — ACADIA Team OS" };

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const { id } = await params;
  const now = new Date();

  // Une mission non visible renvoie la même 404 qu'une mission inexistante.
  const mission = await getMission(db, actor, id, org).catch((error: unknown) => {
    if (error instanceof TeamError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const people = mission.canEdit ? await listAssignableMembers(db, actor) : [];
  const canAssign = people.length > 0;
  // Indication d'interface seulement : le serveur revérifie chaque validation.
  const canValidate = actor.role === "CEO" || actor.leadTeamIds.length > 0;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/team/missions" className="text-blue-600 hover:underline">
          ← Missions
        </Link>
      </p>
      <PageHeader
        title={mission.title}
        subtitle={mission.objective}
        action={<Pill tone={missionStatusTone(mission.status)}>{MISSION_STATUS_LABELS[mission.status]}</Pill>}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Résultat" className="lg:col-span-2">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl font-bold text-slate-900">
              {mission.targetValue
                ? `${formatNumber(mission.value)} / ${formatNumber(mission.targetValue)}`
                : `${mission.tasksCompleted} / ${mission.tasksTotal} tâches`}
            </p>
            <p className="font-semibold text-slate-700">{formatPercent(mission.progress)}</p>
          </div>
          <ProgressBar value={mission.progress} label="Progression de la mission" />
          <p className="mt-2 text-sm text-slate-500">
            Responsable : {mission.owner.name}
            {mission.deadline ? ` · échéance ${formatShortDateFr(mission.deadline)}` : ""}
            {mission.goal ? ` · objectif : ${mission.goal.title}` : ""}
            {mission.metricKey ? ` · mesuré via ${mission.metricKey}` : ""}
          </p>
          {mission.result ? <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{mission.result}</p> : null}
          {mission.canEdit ? (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <MissionControls
                missionId={mission.id}
                status={mission.status}
                currentValue={mission.currentValue}
                measured={!!mission.metricKey}
                result={mission.result}
              />
            </div>
          ) : null}
        </Panel>

        <Panel title="Jalons">
          {mission.milestones.length === 0 ? <Empty>Aucun jalon.</Empty> : null}
          <ul>
            {mission.milestones.map((milestone) => (
              <li key={milestone.id}>
                <MilestoneToggle
                  missionId={mission.id}
                  milestoneId={milestone.id}
                  done={!!milestone.doneAt}
                  title={`${milestone.title}${milestone.dueDate ? ` (${formatShortDateFr(milestone.dueDate)})` : ""}`}
                  editable={mission.canEdit}
                />
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Contributeurs" className="lg:col-span-1">
          <ul className="space-y-2 text-sm">
            <li>
              <span className="font-semibold">{mission.owner.name}</span> <span className="text-slate-500">— responsable</span>
            </li>
            {mission.members.map((entry) => (
              <li key={entry.memberId}>
                <span className="font-semibold">{entry.member.name}</span>{" "}
                <span className="text-slate-500">({ROLE_LABELS[entry.member.role]})</span>
                {entry.contribution ? <p className="text-slate-600">{entry.contribution}</p> : null}
              </li>
            ))}
          </ul>
          {mission.canEdit && canAssign ? (
            <AddMissionMember missionId={mission.id} people={people.map(({ id: personId, name }) => ({ id: personId, name }))} />
          ) : null}
        </Panel>

        <Panel
          title="Tâches"
          className="lg:col-span-2"
          action={
            canAssign ? (
              <NewTaskForm
                selfId={actor.id}
                assignees={people}
                goals={[]}
                missions={[{ id: mission.id, title: mission.title }]}
                defaultMissionId={mission.id}
              />
            ) : null
          }
        >
          {mission.tasks.length === 0 ? <Empty>Aucune tâche liée.</Empty> : null}
          <ul className="divide-y divide-slate-100">
            {mission.tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{task.title}</p>
                  <p className="text-xs text-slate-500">
                    {task.assignee.name}
                    {task.kind === "COUNTER" ? ` · ${task.progress}/${task.target}` : ""}
                    {task._count.evidence ? ` · ${task._count.evidence} preuve(s)` : ""}
                    {task.actualOutcome ? ` · ${task.actualOutcome}` : ""}
                  </p>
                </div>
                <Pill tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Pill>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Blocages ouverts">
          {mission.blockers.length === 0 ? <Empty>Aucun blocage.</Empty> : null}
          <ul className="space-y-2 text-sm">
            {mission.blockers.map((blocker) => (
              <li key={blocker.id}>
                <Pill tone={priorityTone(blocker.priority)}>{BLOCKER_PRIORITY_LABELS[blocker.priority]}</Pill>{" "}
                <span className="font-medium">{blocker.title}</span>
                <p className="text-xs text-slate-500">
                  {blocker.reporter.name} · depuis {formatAge(blocker.createdAt, now)}
                  {blocker.responsible ? ` · ${blocker.responsible.name} doit agir` : " · responsable à désigner"}
                </p>
              </li>
            ))}
          </ul>
          <Link href="/team/blockers" className="mt-3 inline-block text-sm font-medium text-blue-600 hover:underline">
            Gérer les blocages →
          </Link>
        </Panel>

        <Panel title="Preuves récentes" className="lg:col-span-3">
          {mission.evidence.length === 0 ? <Empty>Aucune preuve.</Empty> : null}
          <ul className="divide-y divide-slate-100">
            {mission.evidence.map((evidence) => (
              <li key={evidence.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {EVIDENCE_LABELS[evidence.type]} — {evidence.task.title}
                  </p>
                  <p className="break-words text-xs text-slate-500">
                    {evidence.addedBy.name} · {formatAge(evidence.createdAt, now)}
                    {evidence.note ? ` · ${evidence.note}` : ""}
                  </p>
                  {evidence.url ? (
                    <a href={evidence.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-xs text-blue-600 hover:underline">
                      {evidence.url}
                    </a>
                  ) : null}
                </div>
                {evidence.validatedAt ? (
                  <Pill tone="green">Validée</Pill>
                ) : evidence.addedById !== actor.id && canValidate ? (
                  <EvidenceValidateButton evidenceId={evidence.id} />
                ) : (
                  <Pill>À valider</Pill>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
