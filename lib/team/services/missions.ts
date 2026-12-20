import type { Mission, MissionStatus, Prisma } from "@/lib/generated/team/client";
import { AuditAction, NotificationType, TeamEvent, notify, record } from "@/lib/team/audit";
import { loadMemberRef, type OrgContext } from "@/lib/team/context";
import { dateToDayKey, dayKeyToDate } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid, notFound } from "@/lib/team/errors";
import { missionProgress } from "@/lib/team/formulas";
import {
  canCreateMission,
  canEditMission,
  canManageWorkOf,
  canSeeMission,
  type Actor,
  type MissionRef,
} from "@/lib/team/rbac";
import { measureMany } from "@/lib/team/services/kpis";
import {
  createMissionSchema,
  missionActionSchema,
  type CreateMissionInput,
  type MissionActionInput,
  type MissionFilter,
} from "@/lib/team/validation";

export async function loadMissionRef(db: DbClient, missionId: string) {
  const mission = await db.mission.findUnique({
    where: { id: missionId },
    select: {
      id: true,
      ownerId: true,
      owner: { select: { memberships: { select: { teamId: true } } } },
      members: { select: { memberId: true, member: { select: { memberships: { select: { teamId: true } } } } } },
    },
  });
  if (!mission) return null;
  const ref: MissionRef = {
    ownerId: mission.ownerId,
    memberIds: mission.members.map((member) => member.memberId),
    participantTeamIds: [
      ...new Set([
        ...mission.owner.memberships.map((membership) => membership.teamId),
        ...mission.members.flatMap((member) => member.member.memberships.map((membership) => membership.teamId)),
      ]),
    ],
  };
  return { id: mission.id, ref };
}

/** Filtre SQL de visibilité des missions (impossible d'y accéder en changeant un ID). */
export function missionVisibilityWhere(actor: Actor): Prisma.MissionWhereInput {
  if (actor.role === "CEO" || actor.role === "CTO") return {};
  const or: Prisma.MissionWhereInput[] = [{ ownerId: actor.id }, { members: { some: { memberId: actor.id } } }];
  if (actor.leadTeamIds.length > 0) {
    const inLeadTeams = { memberships: { some: { teamId: { in: actor.leadTeamIds } } } };
    or.push({ owner: inLeadTeams }, { members: { some: { member: inLeadTeams } } });
  }
  return { OR: or };
}

const missionCardInclude = {
  owner: { select: { id: true, name: true } },
  goal: { select: { id: true, title: true } },
  _count: { select: { members: true } },
} satisfies Prisma.MissionInclude;

export type MissionCard = Prisma.MissionGetPayload<{ include: typeof missionCardInclude }> & {
  progress: number | null;
  value: number;
  tasksTotal: number;
  tasksCompleted: number;
  openBlockers: number;
};

async function withProgress<T extends Mission>(db: DbClient, missions: T[], today: string) {
  const ids = missions.map((mission) => mission.id);
  if (ids.length === 0) return [];

  const [taskGroups, blockerGroups] = await Promise.all([
    db.task.groupBy({
      by: ["missionId", "status"],
      where: { missionId: { in: ids }, status: { not: "CANCELLED" } },
      _count: { _all: true },
    }),
    db.blocker.groupBy({
      by: ["missionId"],
      where: { missionId: { in: ids }, status: "OPEN" },
      _count: { _all: true },
    }),
  ]);

  const measurable = missions.filter((mission) => mission.metricKey);
  const measured = await measureMany(
    db,
    measurable.map((mission) => ({
      kpiKey: mission.metricKey as string,
      range: {
        start: mission.startDate ? dateToDayKey(mission.startDate) : dateToDayKey(mission.createdAt),
        end: mission.deadline && dateToDayKey(mission.deadline) < today ? dateToDayKey(mission.deadline) : today,
      },
      dimension: { kind: "COMPANY" as const },
    })),
  );
  const measuredById = new Map(measurable.map((mission, index) => [mission.id, measured[index]]));

  return missions.map((mission) => {
    const groups = taskGroups.filter((group) => group.missionId === mission.id);
    const tasksTotal = groups.reduce((total, group) => total + group._count._all, 0);
    const tasksCompleted = groups.find((group) => group.status === "COMPLETED")?._count._all ?? 0;
    const measuredValue = measuredById.get(mission.id);
    const value = measuredValue ?? mission.currentValue;
    return {
      ...mission,
      value,
      tasksTotal,
      tasksCompleted,
      openBlockers: blockerGroups.find((group) => group.missionId === mission.id)?._count._all ?? 0,
      progress: missionProgress({
        targetValue: mission.targetValue,
        currentValue: value,
        tasksTotal,
        tasksCompleted,
        status: mission.status,
      }),
    };
  });
}

export async function listMissions(
  db: DbClient,
  actor: Actor,
  filter: MissionFilter,
  org: OrgContext,
): Promise<MissionCard[]> {
  const filterWhere: Prisma.MissionWhereInput =
    filter === "all"
      ? {}
      : filter === "mine"
        ? { OR: [{ ownerId: actor.id }, { members: { some: { memberId: actor.id } } }] }
        : { status: filter as MissionStatus };

  const missions = await db.mission.findMany({
    where: { AND: [missionVisibilityWhere(actor), filterWhere] },
    include: missionCardInclude,
    orderBy: [{ status: "asc" }, { deadline: "asc" }, { createdAt: "desc" }],
    take: 100,
  });

  return withProgress(db, missions, org.today);
}

export async function getMission(db: DbClient, actor: Actor, missionId: string, org: OrgContext) {
  const loaded = await loadMissionRef(db, missionId);
  if (!loaded || !canSeeMission(actor, loaded.ref)) throw notFound("Mission introuvable.");

  const mission = await db.mission.findUniqueOrThrow({
    where: { id: missionId },
    include: {
      ...missionCardInclude,
      members: { include: { member: { select: { id: true, name: true, role: true } } }, orderBy: { addedAt: "asc" } },
      milestones: { orderBy: [{ sortOrder: "asc" }, { dueDate: "asc" }] },
      tasks: {
        where: { status: { not: "CANCELLED" } },
        include: {
          assignee: { select: { id: true, name: true } },
          _count: { select: { evidence: true } },
        },
        orderBy: [{ status: "asc" }, { priority: "asc" }],
        take: 200,
      },
      blockers: {
        where: { status: "OPEN" },
        include: { reporter: { select: { id: true, name: true } }, responsible: { select: { id: true, name: true } } },
        orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  const evidence = await db.evidence.findMany({
    where: { task: { missionId } },
    include: { addedBy: { select: { id: true, name: true } }, task: { select: { id: true, title: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const [withMeasure] = await withProgress(db, [mission], org.today);

  return {
    ...withMeasure,
    evidence,
    canEdit: canEditMission(actor, loaded.ref),
  };
}

async function assertCanInvolve(db: DbClient, actor: Actor, memberIds: string[]) {
  if (actor.role === "CEO") return;
  for (const memberId of memberIds) {
    if (memberId === actor.id) continue;
    const ref = await loadMemberRef(db, memberId);
    if (!ref || !canManageWorkOf(actor, ref)) {
      throw forbidden("Vous ne pouvez impliquer que des membres de vos équipes.");
    }
  }
}

export async function createMission(db: Db, actor: Actor, rawInput: CreateMissionInput) {
  if (!canCreateMission(actor)) throw forbidden("Seuls le CEO et les managers créent des missions.");
  const input = createMissionSchema.parse(rawInput);

  const ownerId = input.ownerId ?? actor.id;
  const memberIds = [...new Set(input.members.map((member) => member.memberId))].filter((id) => id !== ownerId);

  const people = await db.member.findMany({
    where: { id: { in: [ownerId, ...memberIds] }, active: true },
    select: { id: true },
  });
  if (people.length !== memberIds.length + 1) throw invalid("Membre inconnu ou inactif.");
  await assertCanInvolve(db, actor, [ownerId, ...memberIds]);

  if (input.goalId) {
    const goal = await db.goal.findUnique({ where: { id: input.goalId }, select: { id: true } });
    if (!goal) throw invalid("Objectif inconnu.");
  }
  if (input.startDate && input.deadline && input.deadline < input.startDate) {
    throw invalid("L'échéance doit suivre le début.");
  }

  return db.$transaction(async (tx) => {
    const mission = await tx.mission.create({
      data: {
        title: input.title,
        objective: input.objective,
        description: input.description ?? null,
        status: input.status,
        ownerId,
        goalId: input.goalId ?? null,
        startDate: input.startDate ? dayKeyToDate(input.startDate) : null,
        deadline: input.deadline ? dayKeyToDate(input.deadline) : null,
        metricKey: input.metricKey ?? null,
        targetValue: input.targetValue ?? null,
        createdById: actor.id,
        members: {
          create: input.members
            .filter((member) => member.memberId !== ownerId)
            .filter((member, index, all) => all.findIndex((m) => m.memberId === member.memberId) === index)
            .map((member) => ({ memberId: member.memberId, contribution: member.contribution ?? null })),
        },
        milestones: { create: input.milestones.map((title, index) => ({ title, sortOrder: index })) },
      },
    });

    await record(tx, {
      actorId: actor.id,
      action: AuditAction.MISSION_CREATED,
      entityType: "Mission",
      entityId: mission.id,
      metadata: { ownerId, members: memberIds, targetValue: mission.targetValue },
      event: TeamEvent.MISSION_CREATED,
    });

    await notify(tx, {
      recipientIds: [ownerId, ...memberIds],
      actorId: actor.id,
      type: NotificationType.MISSION_ASSIGNED,
      title: `Mission : ${mission.title}`,
      link: `/team/missions/${mission.id}`,
    });

    return mission;
  });
}

export async function applyMissionAction(db: Db, actor: Actor, missionId: string, rawInput: MissionActionInput) {
  const input = missionActionSchema.parse(rawInput);
  const loaded = await loadMissionRef(db, missionId);
  if (!loaded || !canSeeMission(actor, loaded.ref)) throw notFound("Mission introuvable.");
  if (!canEditMission(actor, loaded.ref)) throw forbidden("Seuls le CEO et le responsable modifient la mission.");

  const mission = await db.mission.findUniqueOrThrow({ where: { id: missionId } });

  switch (input.action) {
    case "update": {
      const completing = input.status === "COMPLETED" && mission.status !== "COMPLETED";
      const blocking = input.status === "BLOCKED" && mission.status !== "BLOCKED";

      return db.$transaction(async (tx) => {
        const updated = await tx.mission.update({
          where: { id: missionId },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.objective !== undefined ? { objective: input.objective } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.currentValue !== undefined ? { currentValue: input.currentValue } : {}),
            ...(input.targetValue !== undefined ? { targetValue: input.targetValue } : {}),
            ...(input.deadline !== undefined ? { deadline: input.deadline ? dayKeyToDate(input.deadline) : null } : {}),
            ...(input.result !== undefined ? { result: input.result } : {}),
            ...(completing ? { completedAt: new Date() } : {}),
            ...(input.status && input.status !== "COMPLETED" ? { completedAt: null } : {}),
          },
        });

        await record(tx, {
          actorId: actor.id,
          action: completing ? AuditAction.MISSION_COMPLETED : AuditAction.MISSION_UPDATED,
          entityType: "Mission",
          entityId: missionId,
          metadata: input as Prisma.InputJsonValue,
          ...(completing ? { event: TeamEvent.MISSION_COMPLETED } : {}),
        });

        if (blocking) {
          const ceos = await tx.member.findMany({ where: { role: "CEO", active: true }, select: { id: true } });
          await notify(tx, {
            recipientIds: [mission.ownerId, ...ceos.map((ceo) => ceo.id)],
            actorId: actor.id,
            type: NotificationType.MISSION_BLOCKED,
            title: `Mission bloquée : ${mission.title}`,
            link: `/team/missions/${missionId}`,
          });
        }
        return updated;
      });
    }

    case "addMember": {
      await assertCanInvolve(db, actor, [input.memberId]);
      const member = await db.member.findUnique({ where: { id: input.memberId }, select: { active: true } });
      if (!member?.active) throw invalid("Membre inconnu.");
      return db.$transaction(async (tx) => {
        const created = await tx.missionMember.upsert({
          where: { missionId_memberId: { missionId, memberId: input.memberId } },
          create: { missionId, memberId: input.memberId, contribution: input.contribution ?? null },
          update: { contribution: input.contribution ?? null },
        });
        await record(tx, {
          actorId: actor.id,
          action: AuditAction.MISSION_UPDATED,
          entityType: "Mission",
          entityId: missionId,
          metadata: { addedMember: input.memberId },
        });
        await notify(tx, {
          recipientIds: [input.memberId],
          actorId: actor.id,
          type: NotificationType.MISSION_ASSIGNED,
          title: `Mission : ${mission.title}`,
          link: `/team/missions/${missionId}`,
        });
        return created;
      });
    }

    case "removeMember": {
      return db.$transaction(async (tx) => {
        await tx.missionMember.deleteMany({ where: { missionId, memberId: input.memberId } });
        await record(tx, {
          actorId: actor.id,
          action: AuditAction.MISSION_UPDATED,
          entityType: "Mission",
          entityId: missionId,
          metadata: { removedMember: input.memberId },
        });
        return { ok: true };
      });
    }

    case "addMilestone": {
      const count = await db.missionMilestone.count({ where: { missionId } });
      return db.missionMilestone.create({
        data: {
          missionId,
          title: input.title,
          dueDate: input.dueDate ? dayKeyToDate(input.dueDate) : null,
          sortOrder: count,
        },
      });
    }

    case "toggleMilestone": {
      const milestone = await db.missionMilestone.findFirst({ where: { id: input.milestoneId, missionId } });
      if (!milestone) throw notFound("Jalon introuvable.");
      return db.missionMilestone.update({
        where: { id: milestone.id },
        data: { doneAt: input.done ? new Date() : null },
      });
    }
  }
}
