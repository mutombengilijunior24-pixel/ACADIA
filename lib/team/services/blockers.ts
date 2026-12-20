import type { BlockerPriority, BlockerStatus, Prisma } from "@/lib/generated/team/client";
import { AuditAction, NotificationType, TeamEvent, notify, record } from "@/lib/team/audit";
import { loadMemberRef, type OrgContext } from "@/lib/team/context";
import { dayKeyToDate } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid, notFound } from "@/lib/team/errors";
import {
  canActOnTaskOf,
  canReassignBlocker,
  canResolveBlocker,
  canSeeBlocker,
  canSeeMission,
  type Actor,
  type BlockerRef,
} from "@/lib/team/rbac";
import {
  blockerActionSchema,
  createBlockerSchema,
  type BlockerActionInput,
  type CreateBlockerInput,
} from "@/lib/team/validation";
import { loadMissionRef } from "@/lib/team/services/missions";

const blockerInclude = {
  reporter: { select: { id: true, name: true, role: true } },
  responsible: { select: { id: true, name: true } },
  mission: { select: { id: true, title: true } },
  task: { select: { id: true, title: true } },
} satisfies Prisma.BlockerInclude;

export type BlockerListItem = Prisma.BlockerGetPayload<{ include: typeof blockerInclude }>;

/** Filtre SQL de visibilité des blocages (pas de filtrage en mémoire). */
export function blockerVisibilityWhere(actor: Actor): Prisma.BlockerWhereInput {
  if (actor.role === "CEO") return {};
  const or: Prisma.BlockerWhereInput[] = [{ reporterId: actor.id }, { responsibleId: actor.id }];
  if (actor.leadTeamIds.length > 0) {
    or.push({ reporter: { memberships: { some: { teamId: { in: actor.leadTeamIds } } } } });
  }
  return { OR: or };
}

export async function listBlockers(
  db: DbClient,
  actor: Actor,
  filter: { status?: BlockerStatus; priority?: BlockerPriority; take?: number } = {},
): Promise<BlockerListItem[]> {
  return db.blocker.findMany({
    where: {
      AND: [
        blockerVisibilityWhere(actor),
        filter.status ? { status: filter.status } : {},
        filter.priority ? { priority: filter.priority } : {},
      ],
    },
    include: blockerInclude,
    // Enum Postgres : CRITICAL < HIGH < NORMAL ; puis les plus anciens d'abord.
    orderBy: [{ status: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
    take: filter.take ?? 100,
  });
}

async function loadBlockerRef(db: DbClient, blockerId: string) {
  const blocker = await db.blocker.findUnique({ where: { id: blockerId } });
  if (!blocker) return null;
  const reporter = await loadMemberRef(db, blocker.reporterId);
  if (!reporter) return null;
  const ref: BlockerRef = { reporter, responsibleId: blocker.responsibleId };
  return { blocker, ref };
}

export async function createBlocker(db: Db, actor: Actor, rawInput: CreateBlockerInput, org: OrgContext) {
  const input = createBlockerSchema.parse(rawInput);

  let missionId = input.missionId ?? null;

  if (input.taskId) {
    const task = await db.task.findUnique({ where: { id: input.taskId }, select: { assigneeId: true, missionId: true, status: true } });
    const assignee = task ? await loadMemberRef(db, task.assigneeId) : null;
    if (!task || !assignee || !canActOnTaskOf(actor, assignee)) throw invalid("Tâche inconnue.");
    if (task.status === "COMPLETED" || task.status === "CANCELLED") throw invalid("Cette tâche est déjà close.");
    missionId = missionId ?? task.missionId;
  }

  if (missionId) {
    const mission = await loadMissionRef(db, missionId);
    if (!mission || !canSeeMission(actor, mission.ref)) throw invalid("Mission inconnue.");
  }

  if (input.responsibleId) {
    const responsible = await db.member.findUnique({ where: { id: input.responsibleId }, select: { active: true } });
    if (!responsible?.active) throw invalid("Responsable inconnu.");
  }

  return db.$transaction(async (tx) => {
    const blocker = await tx.blocker.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        priority: input.priority,
        deadline: input.deadline ? dayKeyToDate(input.deadline) : null,
        reporterId: actor.id,
        responsibleId: input.responsibleId ?? null,
        missionId,
        taskId: input.taskId ?? null,
      },
    });

    if (input.taskId) {
      await tx.task.update({ where: { id: input.taskId }, data: { status: "BLOCKED" } });
      await record(tx, {
        actorId: actor.id,
        action: AuditAction.TASK_BLOCKED,
        entityType: "Task",
        entityId: input.taskId,
        metadata: { blockerId: blocker.id },
        event: TeamEvent.TASK_BLOCKED,
      });
    }

    await record(tx, {
      actorId: actor.id,
      action: AuditAction.BLOCKER_CREATED,
      entityType: "Blocker",
      entityId: blocker.id,
      metadata: { priority: blocker.priority, taskId: blocker.taskId, missionId: blocker.missionId, day: org.today },
      event: TeamEvent.BLOCKER_CREATED,
      eventProperties: { priority: blocker.priority },
    });

    if (blocker.responsibleId) {
      await notify(tx, {
        recipientIds: [blocker.responsibleId],
        actorId: actor.id,
        type: NotificationType.BLOCKER_ASSIGNED,
        title: `Blocage à traiter : ${blocker.title}`,
        link: "/team/blockers",
      });
    }

    return blocker;
  });
}

export async function applyBlockerAction(db: Db, actor: Actor, blockerId: string, rawInput: BlockerActionInput) {
  const input = blockerActionSchema.parse(rawInput);
  const loaded = await loadBlockerRef(db, blockerId);
  if (!loaded || !canSeeBlocker(actor, loaded.ref)) throw notFound("Blocage introuvable.");
  const { blocker, ref } = loaded;

  switch (input.action) {
    case "resolve": {
      if (!canResolveBlocker(actor, ref)) throw forbidden();
      if (blocker.status === "RESOLVED") return blocker;
      return db.$transaction(async (tx) => {
        const updated = await tx.blocker.update({
          where: { id: blockerId },
          data: { status: "RESOLVED", resolution: input.resolution, resolvedAt: new Date(), resolvedById: actor.id },
        });

        // La tâche bloquée reprend lorsqu'il ne reste aucun blocage ouvert.
        if (blocker.taskId) {
          const stillOpen = await tx.blocker.count({ where: { taskId: blocker.taskId, status: "OPEN" } });
          if (stillOpen === 0) {
            const task = await tx.task.findUnique({ where: { id: blocker.taskId }, select: { status: true, progress: true } });
            if (task?.status === "BLOCKED") {
              await tx.task.update({
                where: { id: blocker.taskId },
                data: { status: task.progress > 0 ? "IN_PROGRESS" : "TODO" },
              });
            }
          }
        }

        await record(tx, {
          actorId: actor.id,
          action: AuditAction.BLOCKER_RESOLVED,
          entityType: "Blocker",
          entityId: blockerId,
          metadata: { ageHours: Math.round((Date.now() - blocker.createdAt.getTime()) / 3_600_000) },
          event: TeamEvent.BLOCKER_RESOLVED,
        });
        return updated;
      });
    }

    case "assign": {
      if (!canReassignBlocker(actor, ref)) throw forbidden();
      const responsible = await db.member.findUnique({ where: { id: input.responsibleId }, select: { active: true } });
      if (!responsible?.active) throw invalid("Responsable inconnu.");
      return db.$transaction(async (tx) => {
        const updated = await tx.blocker.update({ where: { id: blockerId }, data: { responsibleId: input.responsibleId } });
        await record(tx, {
          actorId: actor.id,
          action: AuditAction.BLOCKER_ASSIGNED,
          entityType: "Blocker",
          entityId: blockerId,
          metadata: { responsibleId: input.responsibleId },
        });
        await notify(tx, {
          recipientIds: [input.responsibleId],
          actorId: actor.id,
          type: NotificationType.BLOCKER_ASSIGNED,
          title: `Blocage à traiter : ${blocker.title}`,
          link: "/team/blockers",
        });
        return updated;
      });
    }

    case "reopen": {
      if (!canResolveBlocker(actor, ref)) throw forbidden();
      return db.blocker.update({
        where: { id: blockerId },
        data: { status: "OPEN", resolvedAt: null, resolvedById: null },
      });
    }
  }
}
