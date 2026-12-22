import type { Prisma } from "@/lib/generated/team/client";
import { AuditAction, record } from "@/lib/team/audit";
import { loadMemberRef, managedMemberIds, type OrgContext } from "@/lib/team/context";
import { addDays, dateToDayKey, weekRange, zonedStartOfDay } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { conflict, forbidden, invalid, notFound } from "@/lib/team/errors";
import { scorecard, type Scorecard, type ScorecardCounts } from "@/lib/team/formulas";
import { acadiaLink } from "@/lib/team/identity";
import {
  canAssignRole,
  canManagePeople,
  canManageWorkOf,
  canSeeMember,
  canSeeTeamPage,
  type Actor,
} from "@/lib/team/rbac";
import {
  createMemberSchema,
  createTeamSchema,
  membershipSchema,
  updateMemberSchema,
  type CreateMemberInput,
  type CreateTeamInput,
  type MembershipInput,
  type UpdateMemberInput,
} from "@/lib/team/validation";

export type TimeWindow = { from: Date; to: Date };

export function weekWindow(org: OrgContext): TimeWindow {
  const range = weekRange(org.today);
  return {
    from: zonedStartOfDay(range.start, org.timezone),
    to: zonedStartOfDay(addDays(range.end, 1), org.timezone),
  };
}

const EMPTY_COUNTS: ScorecardCounts = {
  required: 0,
  requiredCompleted: 0,
  expectedOutputs: 0,
  outputsAchieved: 0,
  expectedOutcomes: 0,
  outcomesAchieved: 0,
};

/**
 * Compteurs du scorecard par personne sur une fenêtre.
 * Ne compte que les tâches arrivées à échéance (ou déjà terminées) :
 * une tâche du jour encore en cours ne pénalise pas l'exécution.
 */
export async function scorecardCountsFor(
  db: DbClient,
  memberIds: string[] | null,
  window: TimeWindow,
  now: Date,
): Promise<Map<string, ScorecardCounts>> {
  const base: Prisma.TaskWhereInput = {
    ...(memberIds ? { assigneeId: { in: memberIds } } : {}),
    status: { not: "CANCELLED" },
    AND: [
      {
        OR: [
          { dueAt: { gte: window.from, lt: window.to } },
          { dueAt: null, createdAt: { gte: window.from, lt: window.to } },
        ],
      },
      { OR: [{ dueAt: { lte: now } }, { status: "COMPLETED" }, { dueAt: null }] },
    ],
  };

  const count = (where: Prisma.TaskWhereInput) =>
    db.task.groupBy({ by: ["assigneeId"], where: { AND: [base, where] }, _count: { _all: true } });

  const [required, requiredCompleted, expectedOutputs, outputsAchieved, expectedOutcomes, outcomesAchieved] =
    await Promise.all([
      count({ required: true }),
      count({ required: true, status: "COMPLETED" }),
      count({ expectedOutput: { not: null } }),
      count({ expectedOutput: { not: null }, outputAchieved: true }),
      count({ expectedOutcome: { not: null } }),
      count({ expectedOutcome: { not: null }, outcomeAchieved: true }),
    ]);

  const result = new Map<string, ScorecardCounts>();
  const add = (rows: { assigneeId: string; _count: { _all: number } }[], field: keyof ScorecardCounts) => {
    for (const row of rows) {
      const current = result.get(row.assigneeId) ?? { ...EMPTY_COUNTS };
      current[field] = row._count._all;
      result.set(row.assigneeId, current);
    }
  };
  add(required, "required");
  add(requiredCompleted, "requiredCompleted");
  add(expectedOutputs, "expectedOutputs");
  add(outputsAchieved, "outputsAchieved");
  add(expectedOutcomes, "expectedOutcomes");
  add(outcomesAchieved, "outcomesAchieved");
  return result;
}

export function sumCounts(counts: Iterable<ScorecardCounts>): ScorecardCounts {
  const total = { ...EMPTY_COUNTS };
  for (const entry of counts) {
    for (const key of Object.keys(total) as (keyof ScorecardCounts)[]) total[key] += entry[key];
  }
  return total;
}

async function visibleMemberIds(db: DbClient, actor: Actor): Promise<string[] | null> {
  if (actor.role === "CEO" || actor.role === "HR") return null;
  return [...new Set([actor.id, ...(await managedMemberIds(db, actor))])];
}

export type TeamOverviewRow = {
  id: string;
  name: string;
  email: string;
  role: Actor["role"];
  teams: { id: string; name: string; isLead: boolean }[];
  score: Scorecard;
  openBlockers: number;
  missions: number;
  lastReport: string | null;
};

export async function listTeamOverview(db: Db, actor: Actor, org: OrgContext, now: Date = new Date()) {
  if (!canSeeTeamPage(actor)) throw forbidden();
  const ids = await visibleMemberIds(db, actor);
  const where: Prisma.MemberWhereInput = { active: true, ...(ids ? { id: { in: ids } } : {}) };

  const members = await db.member.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      memberships: { select: { isLead: true, team: { select: { id: true, name: true } } } },
    },
    orderBy: [{ role: "asc" }, { name: "asc" }],
    take: 500,
  });
  const memberIds = members.map((member) => member.id);

  const [counts, blockers, missionMemberships, ownedMissions, reports] = await Promise.all([
    scorecardCountsFor(db, memberIds, weekWindow(org), now),
    db.blocker.groupBy({ by: ["reporterId"], where: { status: "OPEN", reporterId: { in: memberIds } }, _count: { _all: true } }),
    db.missionMember.groupBy({
      by: ["memberId"],
      where: { memberId: { in: memberIds }, mission: { status: { in: ["PLANNED", "ACTIVE", "AT_RISK", "BLOCKED"] } } },
      _count: { _all: true },
    }),
    db.mission.groupBy({
      by: ["ownerId"],
      where: { ownerId: { in: memberIds }, status: { in: ["PLANNED", "ACTIVE", "AT_RISK", "BLOCKED"] } },
      _count: { _all: true },
    }),
    db.dailyReport.groupBy({ by: ["memberId"], where: { memberId: { in: memberIds } }, _max: { date: true } }),
  ]);

  const rows: TeamOverviewRow[] = members.map((member) => {
    const lastReportDate = reports.find((report) => report.memberId === member.id)?._max.date;
    return {
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      teams: member.memberships.map((membership) => ({ ...membership.team, isLead: membership.isLead })),
      score: scorecard(counts.get(member.id) ?? EMPTY_COUNTS),
      openBlockers: blockers.find((row) => row.reporterId === member.id)?._count._all ?? 0,
      missions:
        (missionMemberships.find((row) => row.memberId === member.id)?._count._all ?? 0) +
        (ownedMissions.find((row) => row.ownerId === member.id)?._count._all ?? 0),
      lastReport: lastReportDate ? dateToDayKey(lastReportDate) : null,
    };
  });

  return { rows, total: scorecard(sumCounts(counts.values())) };
}

export async function getMemberProfile(db: Db, actor: Actor, memberId: string, org: OrgContext, now: Date = new Date()) {
  const ref = await loadMemberRef(db, memberId);
  if (!ref || !canSeeMember(actor, ref)) throw notFound("Membre introuvable.");

  const [member, counts, blockers, missions, reports] = await Promise.all([
    db.member.findUniqueOrThrow({
      where: { id: memberId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        memberships: { select: { isLead: true, team: { select: { id: true, name: true } } } },
      },
    }),
    scorecardCountsFor(db, [memberId], weekWindow(org), now),
    db.blocker.findMany({
      where: { OR: [{ reporterId: memberId }, { responsibleId: memberId }], status: "OPEN" },
      include: { reporter: { select: { name: true } }, responsible: { select: { name: true } } },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      take: 20,
    }),
    db.mission.findMany({
      where: { OR: [{ ownerId: memberId }, { members: { some: { memberId } } }] },
      select: { id: true, title: true, status: true, deadline: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.dailyReport.findMany({ where: { memberId }, orderBy: { date: "desc" }, take: 7 }),
  ]);

  return {
    member,
    score: scorecard(counts.get(memberId) ?? EMPTY_COUNTS),
    blockers,
    missions,
    reports,
    canManage: canManageWorkOf(actor, ref),
  };
}

/** Membres vers qui l'acteur peut assigner (lui-même + équipes dirigées ; tous pour le CEO). */
export async function listAssignableMembers(db: DbClient, actor: Actor) {
  const ids = actor.role === "CEO" ? null : [...new Set([actor.id, ...(await managedMemberIds(db, actor))])];
  return db.member.findMany({
    where: { active: true, ...(ids ? { id: { in: ids } } : {}) },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
}

/** Annuaire minimal (nom, rôle) : utile pour désigner un responsable de blocage. */
export async function listDirectory(db: DbClient) {
  return db.member.findMany({
    where: { active: true },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function listTeams(db: DbClient) {
  return db.team.findMany({
    include: { members: { include: { member: { select: { id: true, name: true, role: true } } } } },
    orderBy: { name: "asc" },
  });
}

export async function listAllMembers(db: DbClient, actor: Actor) {
  if (!canManagePeople(actor)) throw forbidden();
  return db.member.findMany({
    include: { memberships: { include: { team: { select: { id: true, name: true } } } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
}

export async function createMember(db: Db, actor: Actor, rawInput: CreateMemberInput) {
  if (!canManagePeople(actor)) throw forbidden();
  const input = createMemberSchema.parse(rawInput);
  if (!canAssignRole(actor, input.role, null)) throw forbidden("Vous ne pouvez pas attribuer ce rôle.");

  const existing = await db.member.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw conflict("Un membre existe déjà avec cet email.");

  if (input.teamIds.length > 0) {
    const teams = await db.team.count({ where: { id: { in: input.teamIds } } });
    if (teams !== new Set(input.teamIds).size) throw invalid("Équipe inconnue.");
  }

  return db.$transaction(async (tx) => {
    const member = await tx.member.create({
      data: {
        email: input.email,
        name: input.name,
        role: input.role,
        memberships: { create: [...new Set(input.teamIds)].map((teamId) => ({ teamId })) },
      },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.MEMBER_ADDED,
      entityType: "Member",
      entityId: member.id,
      metadata: { role: member.role, teamIds: input.teamIds },
    });
    return member;
  });
}

export async function updateMember(db: Db, actor: Actor, memberId: string, rawInput: UpdateMemberInput) {
  if (!canManagePeople(actor)) throw forbidden();
  const input = updateMemberSchema.parse(rawInput);
  const member = await db.member.findUnique({ where: { id: memberId } });
  if (!member) throw notFound("Membre introuvable.");

  // HR ne peut ni modifier un CEO, ni promouvoir quelqu'un CEO.
  if (actor.role !== "CEO" && member.role === "CEO") throw forbidden();
  if (input.role && !canAssignRole(actor, input.role, member.role)) throw forbidden("Vous ne pouvez pas attribuer ce rôle.");
  if (memberId === actor.id && input.active === false) throw invalid("Vous ne pouvez pas vous désactiver vous-même.");
  if (member.role === "CEO" && input.role && input.role !== "CEO") {
    const ceos = await db.member.count({ where: { role: "CEO", active: true } });
    if (ceos <= 1) throw invalid("ACADIA doit conserver au moins un CEO actif.");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.member.update({ where: { id: memberId }, data: input });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.MEMBER_UPDATED,
      entityType: "Member",
      entityId: memberId,
      metadata: input,
    });
    return updated;
  });
}

/**
 * Autorise le compte ACADIA d'un membre à ouvrir sa fiche, quand ce compte a été créé
 * après son ajout à l'équipe (voir acadiaAccess). Décision humaine du CEO ou des RH.
 */
export async function approveAcadiaAccount(db: Db, actor: Actor, memberId: string, acadiaAccountId: string) {
  if (!canManagePeople(actor)) throw forbidden();
  const member = await db.member.findUnique({ where: { id: memberId } });
  if (!member) throw notFound("Membre introuvable.");
  if (actor.role !== "CEO" && member.role === "CEO") throw forbidden();
  if (!member.active) throw invalid("Réactivez d'abord ce membre.");

  return db.$transaction(async (tx) => {
    await tx.member.update({ where: { id: memberId }, data: { authUserId: acadiaLink(acadiaAccountId) } });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.MEMBER_UPDATED,
      entityType: "Member",
      entityId: memberId,
      metadata: { acadiaAccountApproved: true },
    });
    return { ok: true };
  });
}

export async function createTeam(db: Db, actor: Actor, rawInput: CreateTeamInput) {
  if (!canManagePeople(actor)) throw forbidden();
  const input = createTeamSchema.parse(rawInput);
  const existing = await db.team.findUnique({ where: { name: input.name }, select: { id: true } });
  if (existing) throw conflict("Cette équipe existe déjà.");
  return db.$transaction(async (tx) => {
    const team = await tx.team.create({ data: { name: input.name, description: input.description ?? null } });
    await record(tx, { actorId: actor.id, action: AuditAction.TEAM_CREATED, entityType: "Team", entityId: team.id });
    return team;
  });
}

export async function setMembership(db: Db, actor: Actor, rawInput: MembershipInput) {
  if (!canManagePeople(actor)) throw forbidden();
  const input = membershipSchema.parse(rawInput);
  const [team, member] = await Promise.all([
    db.team.findUnique({ where: { id: input.teamId }, select: { id: true } }),
    db.member.findUnique({ where: { id: input.memberId }, select: { id: true } }),
  ]);
  if (!team || !member) throw notFound();

  return db.$transaction(async (tx) => {
    if (input.remove) {
      await tx.teamMember.deleteMany({ where: { teamId: input.teamId, memberId: input.memberId } });
    } else {
      await tx.teamMember.upsert({
        where: { teamId_memberId: { teamId: input.teamId, memberId: input.memberId } },
        create: { teamId: input.teamId, memberId: input.memberId, isLead: input.isLead },
        update: { isLead: input.isLead },
      });
    }
    await record(tx, {
      actorId: actor.id,
      action: input.remove ? AuditAction.MEMBER_UPDATED : AuditAction.MEMBER_ADDED,
      entityType: "Team",
      entityId: input.teamId,
      metadata: { memberId: input.memberId, isLead: input.isLead, removed: input.remove },
    });
    return { ok: true };
  });
}
