import type { Prisma, TaskStatus } from "@/lib/generated/team/client";
import { AuditAction, NotificationType, TeamEvent, notify, record } from "@/lib/team/audit";
import { loadMemberRef, type OrgContext } from "@/lib/team/context";
import {
  addDays,
  isoWeekKey,
  monthKey,
  periodDueAt,
  recurrencePeriod,
  zonedStartOfDay,
} from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { conflict, forbidden, invalid, notFound } from "@/lib/team/errors";
import { counterStatus } from "@/lib/team/formulas";
import {
  canActOnTaskOf,
  canManageWorkOf,
  canSeeMember,
  canSeeMission,
  canEditMission,
  canValidateEvidence,
  type Actor,
  type MemberRef,
} from "@/lib/team/rbac";
import { applyTaskMetricDelta } from "@/lib/team/services/kpis";
import {
  addEvidenceSchema,
  createTaskSchema,
  taskActionSchema,
  type AddEvidenceInput,
  type CreateTaskInput,
  type TaskActionInput,
} from "@/lib/team/validation";

const OPEN_STATUSES: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED"];

// ------------------------------------------------------------
// Génération automatique (idempotente)
// ------------------------------------------------------------

type GenerationMember = { id: string; role: Actor["role"]; teamId: string | null };

async function generateFor(db: DbClient, members: GenerationMember[], org: OrgContext): Promise<number> {
  if (members.length === 0) return 0;

  const roles = [...new Set(members.map((member) => member.role))];
  const templates = await db.taskTemplate.findMany({
    where: { role: { in: roles }, enabled: true, frequency: { not: "ONCE" } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });

  const rows: Prisma.TaskCreateManyInput[] = [];

  for (const member of members) {
    for (const template of templates) {
      if (template.role !== member.role || template.frequency === "ONCE") continue;
      const { periodKey, range } = recurrencePeriod(template.frequency, org.today);
      rows.push({
        title: template.title,
        description: template.description,
        kind: template.target > 1 ? "COUNTER" : "CHECK",
        target: template.target,
        metricKey: template.metricKey,
        priority: template.priority,
        recurrence: template.frequency,
        periodKey,
        required: template.required,
        evidenceRequired: template.evidenceRequired,
        essentialOp: true,
        expectedOutput: template.expectedOutput,
        expectedOutcome: template.expectedOutcome,
        dueAt: periodDueAt(range, org.timezone),
        assigneeId: member.id,
        teamId: member.teamId,
        templateId: template.id,
      });
    }
  }

  if (rows.length === 0) return 0;

  // La contrainte unique (assigneeId, templateId, periodKey) garantit l'idempotence,
  // y compris en cas d'appels concurrents.
  const result = await db.task.createMany({ data: rows, skipDuplicates: true });
  return result.count;
}

async function generationMembers(db: DbClient, where: Prisma.MemberWhereInput): Promise<GenerationMember[]> {
  const members = await db.member.findMany({
    where: { ...where, active: true },
    select: {
      id: true,
      role: true,
      memberships: { select: { teamId: true }, orderBy: { joinedAt: "asc" }, take: 1 },
    },
  });
  return members.map((member) => ({
    id: member.id,
    role: member.role,
    teamId: member.memberships[0]?.teamId ?? null,
  }));
}

/**
 * Génération déjà effectuée par ce processus serveur (clé membre|jour). Purement une
 * optimisation : l'idempotence reste garantie par la contrainte unique en base.
 */
const generatedToday = new Set<string>();

/** Génère les tâches récurrentes de la période courante pour une personne. */
export async function generateTasksForMember(db: DbClient, memberId: string, org: OrgContext) {
  const memoKey = `${memberId}|${org.today}`;
  if (generatedToday.has(memoKey)) return { created: 0 };
  const result = await generateTasksForMemberUncached(db, memberId, org);
  if (generatedToday.size > 10_000) generatedToday.clear();
  generatedToday.add(memoKey);
  return result;
}

async function generateTasksForMemberUncached(db: DbClient, memberId: string, org: OrgContext) {
  const members = await generationMembers(db, { id: memberId });
  const created = await generateFor(db, members, org);
  if (created > 0) {
    await record(db, {
      actorId: null,
      action: AuditAction.TASK_CREATED,
      entityType: "Member",
      entityId: memberId,
      metadata: { generated: created, day: org.today },
      event: TeamEvent.TASK_CREATED,
      eventProperties: { generated: created, memberId },
    });
  }
  return { created };
}

/** Génère pour toute l'équipe (cron ou CEO). */
export async function generateTasksForEveryone(db: DbClient, org: OrgContext, actorId: string | null) {
  const members = await generationMembers(db, {});
  const created = await generateFor(db, members, org);
  if (created > 0) {
    await record(db, {
      actorId,
      action: AuditAction.TASK_CREATED,
      entityType: "Organisation",
      entityId: "acadia",
      metadata: { generated: created, day: org.today, members: members.length },
      event: TeamEvent.TASK_CREATED,
      eventProperties: { generated: created },
    });
  }
  return { created, members: members.length };
}

// ------------------------------------------------------------
// Lecture
// ------------------------------------------------------------

const taskListInclude = {
  goal: { select: { id: true, title: true } },
  mission: { select: { id: true, title: true } },
  template: { select: { sortOrder: true } },
  assignee: { select: { id: true, name: true } },
  _count: { select: { evidence: true } },
} satisfies Prisma.TaskInclude;

export type TaskListItem = Prisma.TaskGetPayload<{ include: typeof taskListInclude }>;

function sortTasks<T extends { priority: string; template: { sortOrder: number } | null; createdAt: Date }>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      a.priority.localeCompare(b.priority) ||
      (a.template?.sortOrder ?? 1000) - (b.template?.sortOrder ?? 1000) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

/**
 * Tâches de « Aujourd'hui » : périodes courantes (jour/semaine/mois) + tâches
 * ponctuelles ouvertes + tâches ponctuelles terminées aujourd'hui.
 * Ne charge jamais l'historique complet.
 */
export async function listTodayTasks(db: DbClient, memberId: string, org: OrgContext): Promise<TaskListItem[]> {
  const startOfToday = zonedStartOfDay(org.today, org.timezone);
  const tasks = await db.task.findMany({
    where: {
      assigneeId: memberId,
      status: { not: "CANCELLED" },
      OR: [
        { periodKey: { in: [org.today, isoWeekKey(org.today), monthKey(org.today)] } },
        { recurrence: "ONCE", status: { in: OPEN_STATUSES } },
        { recurrence: "ONCE", status: "COMPLETED", completedAt: { gte: startOfToday } },
      ],
    },
    include: taskListInclude,
    take: 200,
  });
  return sortTasks(tasks);
}

export async function listTasksOfMember(
  db: DbClient,
  actor: Actor,
  memberId: string,
  options: { from: Date; to: Date },
): Promise<TaskListItem[]> {
  const target = await loadMemberRef(db, memberId);
  if (!target || !canSeeMember(actor, target)) throw notFound();
  return db.task.findMany({
    where: {
      assigneeId: memberId,
      OR: [
        { dueAt: { gte: options.from, lt: options.to } },
        { dueAt: null, createdAt: { gte: options.from, lt: options.to } },
        { status: { in: OPEN_STATUSES }, dueAt: { lt: options.from } },
      ],
    },
    include: taskListInclude,
    orderBy: [{ status: "asc" }, { priority: "asc" }, { dueAt: "asc" }],
    take: 200,
  });
}

async function loadTask(db: DbClient, actor: Actor, taskId: string, mode: "read" | "act") {
  const task = await db.task.findUnique({ where: { id: taskId } });
  if (!task) throw notFound("Tâche introuvable.");
  const assignee = await loadMemberRef(db, task.assigneeId);
  if (!assignee) throw notFound("Tâche introuvable.");

  // Une tâche invisible renvoie 404 (pas d'énumération d'identifiants).
  if (!canSeeMember(actor, assignee) && !canActOnTaskOf(actor, assignee)) throw notFound("Tâche introuvable.");
  if (mode === "act" && !canActOnTaskOf(actor, assignee)) throw forbidden();

  return { task, assignee };
}

export async function getTask(db: DbClient, actor: Actor, taskId: string) {
  await loadTask(db, actor, taskId, "read");
  return db.task.findUniqueOrThrow({
    where: { id: taskId },
    include: {
      ...taskListInclude,
      evidence: { orderBy: { createdAt: "desc" }, include: { addedBy: { select: { id: true, name: true } } } },
      blockers: { where: { status: "OPEN" }, select: { id: true, title: true, priority: true } },
    },
  });
}

// ------------------------------------------------------------
// Création
// ------------------------------------------------------------

export async function createTask(db: Db, actor: Actor, rawInput: CreateTaskInput, org: OrgContext) {
  const input = createTaskSchema.parse(rawInput);
  const assigneeId = input.assigneeId ?? actor.id;

  const assignee = await db.member.findUnique({
    where: { id: assigneeId },
    select: { id: true, active: true, memberships: { select: { teamId: true }, orderBy: { joinedAt: "asc" } } },
  });
  if (!assignee || !assignee.active) throw invalid("Personne assignée inconnue ou inactive.");
  const assigneeRef: MemberRef = { id: assignee.id, teamIds: assignee.memberships.map((m) => m.teamId) };

  if (assigneeId !== actor.id && !canManageWorkOf(actor, assigneeRef)) {
    throw forbidden("Vous ne pouvez assigner des tâches qu'aux membres de vos équipes.");
  }

  if (input.goalId) {
    const goal = await db.goal.findUnique({ where: { id: input.goalId }, select: { id: true } });
    if (!goal) throw invalid("Objectif inconnu.");
  }

  let addAssigneeToMission = false;
  if (input.missionId) {
    const mission = await db.mission.findUnique({
      where: { id: input.missionId },
      select: {
        ownerId: true,
        members: { select: { memberId: true, member: { select: { memberships: { select: { teamId: true } } } } } },
        owner: { select: { memberships: { select: { teamId: true } } } },
      },
    });
    if (!mission) throw invalid("Mission inconnue.");
    const missionRef = {
      ownerId: mission.ownerId,
      memberIds: mission.members.map((m) => m.memberId),
      participantTeamIds: [
        ...mission.owner.memberships.map((m) => m.teamId),
        ...mission.members.flatMap((m) => m.member.memberships.map((x) => x.teamId)),
      ],
    };
    if (!canSeeMission(actor, missionRef)) throw invalid("Mission inconnue.");
    const isParticipant = missionRef.ownerId === assigneeId || missionRef.memberIds.includes(assigneeId);
    if (!isParticipant) {
      if (!canEditMission(actor, missionRef)) throw invalid("La personne assignée ne participe pas à cette mission.");
      addAssigneeToMission = true;
    }
  }

  const teamId = input.teamId ?? assigneeRef.teamIds[0] ?? null;
  if (teamId && !assigneeRef.teamIds.includes(teamId)) throw invalid("La personne n'appartient pas à cette équipe.");

  const task = await db.$transaction(async (tx) => {
    if (addAssigneeToMission && input.missionId) {
      await tx.missionMember.create({ data: { missionId: input.missionId, memberId: assigneeId } });
    }

    const created = await tx.task.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        kind: input.target > 1 ? "COUNTER" : "CHECK",
        target: input.target,
        metricKey: input.metricKey ?? null,
        priority: input.priority,
        recurrence: "ONCE",
        required: input.required,
        evidenceRequired: input.evidenceRequired,
        essentialOp: input.essentialOp,
        // Échéance = fin du jour indiqué (heure locale de l'organisation).
        dueAt: input.dueDate ? new Date(zonedStartOfDay(addDays(input.dueDate, 1), org.timezone).getTime() - 1) : null,
        expectedOutput: input.expectedOutput ?? null,
        expectedOutcome: input.expectedOutcome ?? null,
        assigneeId,
        createdById: actor.id,
        teamId,
        goalId: input.goalId ?? null,
        missionId: input.missionId ?? null,
      },
    });

    await record(tx, {
      actorId: actor.id,
      action: AuditAction.TASK_CREATED,
      entityType: "Task",
      entityId: created.id,
      metadata: { assigneeId, missionId: created.missionId, goalId: created.goalId },
      event: TeamEvent.TASK_CREATED,
    });

    await notify(tx, {
      recipientIds: [assigneeId],
      actorId: actor.id,
      type: NotificationType.TASK_ASSIGNED,
      title: `Nouvelle tâche : ${created.title}`,
      link: "/team/today",
    });

    return created;
  });

  // Règle de priorisation : une tâche sans finalité est signalée.
  const orphan = !task.goalId && !task.missionId && !task.essentialOp;
  return { task, orphan };
}

// ------------------------------------------------------------
// Actions
// ------------------------------------------------------------

export async function applyTaskAction(
  db: Db,
  actor: Actor,
  taskId: string,
  rawInput: TaskActionInput,
  org: OrgContext,
) {
  const input = taskActionSchema.parse(rawInput);
  const { task, assignee } = await loadTask(db, actor, taskId, "act");

  switch (input.action) {
    case "increment":
    case "setProgress": {
      if (task.kind !== "COUNTER") throw invalid("Cette tâche n'est pas un compteur.");
      if (task.status === "CANCELLED") throw invalid("Tâche annulée.");
      const next = input.action === "increment" ? Math.max(0, task.progress + input.delta) : input.value;
      return updateCounter(db, actor, task, next, org);
    }

    case "complete": {
      if (task.status === "CANCELLED") throw invalid("Tâche annulée.");
      if (task.evidenceRequired) {
        const evidenceCount = await db.evidence.count({ where: { taskId } });
        if (evidenceCount === 0) throw invalid("Une preuve est requise avant de terminer cette tâche.");
      }
      const wasCompleted = task.status === "COMPLETED";
      return db.$transaction(async (tx) => {
        const updated = await tx.task.update({
          where: { id: taskId },
          data: {
            status: "COMPLETED",
            completedAt: wasCompleted ? task.completedAt : new Date(),
            completedById: wasCompleted ? task.completedById : actor.id,
            ...resultPatch(input),
          },
        });
        if (!wasCompleted) {
          await record(tx, {
            actorId: actor.id,
            action: AuditAction.TASK_COMPLETED,
            entityType: "Task",
            entityId: taskId,
            metadata: { assigneeId: assignee.id },
            event: TeamEvent.TASK_COMPLETED,
          });
        }
        return updated;
      });
    }

    case "result":
      return db.task.update({ where: { id: taskId }, data: resultPatch(input) });

    case "start": {
      if (task.status !== "TODO") return task;
      return db.task.update({ where: { id: taskId }, data: { status: "IN_PROGRESS" } });
    }

    case "reopen": {
      if (task.status !== "COMPLETED" && task.status !== "CANCELLED") return task;
      return db.$transaction(async (tx) => {
        const updated = await tx.task.update({
          where: { id: taskId },
          data: { status: task.progress > 0 ? "IN_PROGRESS" : "TODO", completedAt: null, completedById: null },
        });
        await record(tx, {
          actorId: actor.id,
          action: AuditAction.TASK_REOPENED,
          entityType: "Task",
          entityId: taskId,
        });
        return updated;
      });
    }

    case "cancel": {
      const ownAdHoc = task.createdById === actor.id && task.assigneeId === actor.id && !task.templateId;
      if (!ownAdHoc && !canManageWorkOf(actor, assignee)) {
        throw forbidden("Seul un responsable peut annuler cette tâche.");
      }
      return db.$transaction(async (tx) => {
        const updated = await tx.task.update({ where: { id: taskId }, data: { status: "CANCELLED" } });
        await record(tx, {
          actorId: actor.id,
          action: AuditAction.TASK_CANCELLED,
          entityType: "Task",
          entityId: taskId,
        });
        return updated;
      });
    }
  }
}

function resultPatch(input: {
  actualOutput?: string | null;
  outputAchieved?: boolean | null;
  actualOutcome?: string | null;
  outcomeAchieved?: boolean | null;
}): Prisma.TaskUpdateInput {
  const patch: Prisma.TaskUpdateInput = {};
  if (input.actualOutput !== undefined) patch.actualOutput = input.actualOutput;
  if (input.outputAchieved !== undefined) patch.outputAchieved = input.outputAchieved;
  if (input.actualOutcome !== undefined) patch.actualOutcome = input.actualOutcome;
  if (input.outcomeAchieved !== undefined) patch.outcomeAchieved = input.outcomeAchieved;
  return patch;
}

async function updateCounter(
  db: Db,
  actor: Actor,
  task: Awaited<ReturnType<typeof loadTask>>["task"],
  nextProgress: number,
  org: OrgContext,
) {
  const delta = nextProgress - task.progress;
  if (delta === 0) return task;

  const nextStatus = counterStatus(nextProgress, task.target, task.status);
  const becameCompleted = nextStatus === "COMPLETED" && task.status !== "COMPLETED";
  const leftCompleted = task.status === "COMPLETED" && nextStatus !== "COMPLETED";

  return db.$transaction(async (tx) => {
    // Verrou optimiste : échoue si la progression a changé entre-temps.
    const { count } = await tx.task.updateMany({
      where: { id: task.id, progress: task.progress },
      data: {
        progress: nextProgress,
        status: nextStatus,
        ...(becameCompleted ? { completedAt: new Date(), completedById: actor.id } : {}),
        ...(leftCompleted ? { completedAt: null, completedById: null } : {}),
      },
    });
    if (count === 0) throw conflict("La tâche a été modifiée entre-temps. Rechargez et réessayez.");

    const assignee = await tx.member.findUniqueOrThrow({ where: { id: task.assigneeId }, select: { role: true } });
    await applyTaskMetricDelta(tx, {
      kpiKey: task.metricKey,
      today: org.today,
      memberId: task.assigneeId,
      teamId: task.teamId,
      role: assignee.role,
      delta,
    });

    if (becameCompleted) {
      await record(tx, {
        actorId: actor.id,
        action: AuditAction.TASK_COMPLETED,
        entityType: "Task",
        entityId: task.id,
        metadata: { progress: nextProgress, target: task.target },
        event: TeamEvent.TASK_COMPLETED,
      });
    }

    return tx.task.findUniqueOrThrow({ where: { id: task.id } });
  });
}

// ------------------------------------------------------------
// Preuves
// ------------------------------------------------------------

export async function addEvidence(db: Db, actor: Actor, taskId: string, rawInput: AddEvidenceInput) {
  const input = addEvidenceSchema.parse(rawInput);
  await loadTask(db, actor, taskId, "act");

  return db.$transaction(async (tx) => {
    const evidence = await tx.evidence.create({
      data: {
        taskId,
        type: input.type,
        url: input.url ?? null,
        note: input.note ?? null,
        addedById: actor.id,
      },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.EVIDENCE_ADDED,
      entityType: "Evidence",
      entityId: evidence.id,
      metadata: { taskId, type: input.type },
    });
    return evidence;
  });
}

export async function validateEvidence(db: Db, actor: Actor, evidenceId: string) {
  const evidence = await db.evidence.findUnique({
    where: { id: evidenceId },
    include: { task: { select: { assigneeId: true } } },
  });
  if (!evidence) throw notFound("Preuve introuvable.");

  const assignee = await loadMemberRef(db, evidence.task.assigneeId);
  if (!assignee) throw notFound("Preuve introuvable.");
  if (!canSeeMember(actor, assignee) && !canManageWorkOf(actor, assignee)) throw notFound("Preuve introuvable.");
  if (!canValidateEvidence(actor, evidence, assignee)) {
    throw forbidden("Vous ne pouvez pas valider cette preuve.");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.evidence.update({
      where: { id: evidenceId },
      data: { validatedById: actor.id, validatedAt: new Date() },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.EVIDENCE_VALIDATED,
      entityType: "Evidence",
      entityId: evidenceId,
    });
    return updated;
  });
}

// ------------------------------------------------------------
// Notifications
// ------------------------------------------------------------

export async function listNotifications(db: DbClient, actor: Actor, limit = 10) {
  return db.notification.findMany({
    where: { recipientId: actor.id, readAt: null },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

export async function markNotificationsRead(db: DbClient, actor: Actor, ids?: string[]) {
  await db.notification.updateMany({
    where: { recipientId: actor.id, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
}
