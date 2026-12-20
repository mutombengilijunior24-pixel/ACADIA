import type { Goal, GoalPeriod, Prisma } from "@/lib/generated/team/client";
import { AuditAction, TeamEvent, record } from "@/lib/team/audit";
import { loadMemberRef, managedMemberIds, type OrgContext } from "@/lib/team/context";
import { dateToDayKey, dayKeyToDate, elapsedFraction } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid, notFound } from "@/lib/team/errors";
import { goalHealth, goalProgress, type Health } from "@/lib/team/formulas";
import { canSeeGoal, canSeeKpi, canWriteGoal, REVENUE_KPIS, type Actor, type GoalRef } from "@/lib/team/rbac";
import { measureMany, type MeasureDimension } from "@/lib/team/services/kpis";
import {
  createGoalSchema,
  updateGoalSchema,
  type CreateGoalInput,
  type UpdateGoalInput,
} from "@/lib/team/validation";

export type GoalView = Goal & {
  /** Valeur effective : mesurée via le KPI lié, sinon saisie manuelle. */
  value: number;
  measured: boolean;
  progress: number | null;
  health: Health;
  owner: { id: string; name: string } | null;
  team: { id: string; name: string } | null;
  missions: { id: string; title: string; status: string }[];
};

const goalInclude = {
  owner: { select: { id: true, name: true } },
  team: { select: { id: true, name: true } },
  missions: { select: { id: true, title: true, status: true }, take: 5 },
} satisfies Prisma.GoalInclude;

function dimensionOf(goal: Goal): MeasureDimension | null {
  switch (goal.scope) {
    case "COMPANY":
      return { kind: "COMPANY" };
    case "TEAM":
      return goal.teamId ? { kind: "TEAM", teamId: goal.teamId } : null;
    case "INDIVIDUAL":
      return goal.ownerId ? { kind: "INDIVIDUAL", memberId: goal.ownerId } : null;
    case "CAMPAIGN":
      return goal.segment ? { kind: "CAMPAIGN", segment: goal.segment } : null;
    case "ROLE":
      return goal.role ? { kind: "ROLE", role: goal.role } : null;
    case "MISSION":
      return { kind: "COMPANY" };
  }
}

/** Calcule valeur, progression et santé de chaque objectif en une seule agrégation KPI. */
export async function withMeasures(
  db: DbClient,
  goals: Prisma.GoalGetPayload<{ include: typeof goalInclude }>[],
  today: string,
): Promise<GoalView[]> {
  const measurable = goals
    .map((goal, index) => ({ goal, index, dimension: dimensionOf(goal) }))
    .filter((entry) => entry.goal.metricKey && entry.dimension);

  const values = await measureMany(
    db,
    measurable.map((entry) => ({
      kpiKey: entry.goal.metricKey as string,
      range: { start: dateToDayKey(entry.goal.startDate), end: dateToDayKey(entry.goal.endDate) },
      dimension: entry.dimension as MeasureDimension,
    })),
  );

  const measuredByIndex = new Map<number, number | null>();
  measurable.forEach((entry, i) => measuredByIndex.set(entry.index, values[i]));

  return goals.map((goal, index) => {
    const measuredValue = measuredByIndex.get(index);
    const measured = measuredValue !== undefined && measuredValue !== null;
    const value = measured ? (measuredValue as number) : goal.current;
    const progress = goalProgress(value, goal.target, goal.direction);
    const range = { start: dateToDayKey(goal.startDate), end: dateToDayKey(goal.endDate) };
    const health = goalHealth({
      progress,
      elapsed: elapsedFraction(range, today),
      status: goal.status,
      direction: goal.direction,
    });
    return { ...goal, value, measured, progress, health };
  });
}

/** Filtre SQL de visibilité des objectifs. */
export async function goalVisibilityWhere(db: DbClient, actor: Actor): Promise<Prisma.GoalWhereInput> {
  if (actor.role === "CEO") return {};
  // Un objectif mesuré par les recettes montrerait le chiffre d'affaires réel : CEO uniquement.
  const withoutRevenue: Prisma.GoalWhereInput = { OR: [{ metricKey: null }, { metricKey: { notIn: [...REVENUE_KPIS] } }] };
  if (actor.role === "HR") return withoutRevenue;
  const managed = await managedMemberIds(db, actor);
  return {
    AND: [withoutRevenue],
    OR: [
      { scope: { in: ["COMPANY", "CAMPAIGN", "MISSION"] } },
      { scope: "ROLE", role: actor.role },
      { scope: "TEAM", teamId: { in: actor.teamIds } },
      { scope: "INDIVIDUAL", ownerId: { in: [actor.id, ...managed] } },
    ],
  };
}

export async function listGoals(
  db: DbClient,
  actor: Actor,
  org: OrgContext,
  filter: { period?: GoalPeriod; activeOnly?: boolean; scope?: Goal["scope"]; ownerId?: string } = {},
): Promise<GoalView[]> {
  const today = dayKeyToDate(org.today);
  const goals = await db.goal.findMany({
    where: {
      AND: [
        await goalVisibilityWhere(db, actor),
        filter.period ? { period: filter.period } : {},
        filter.scope ? { scope: filter.scope } : {},
        filter.ownerId ? { ownerId: filter.ownerId } : {},
        filter.activeOnly
          ? { status: { in: ["ACTIVE", "AT_RISK"] }, startDate: { lte: today }, endDate: { gte: today } }
          : {},
      ],
    },
    include: goalInclude,
    orderBy: [{ scope: "asc" }, { endDate: "asc" }],
    take: 200,
  });
  return withMeasures(db, goals, org.today);
}

async function goalRef(db: DbClient, goal: Pick<Goal, "scope" | "teamId" | "role" | "ownerId">): Promise<GoalRef> {
  return {
    scope: goal.scope,
    teamId: goal.teamId,
    role: goal.role,
    owner: goal.ownerId ? await loadMemberRef(db, goal.ownerId) : null,
  };
}

export async function getGoal(db: DbClient, actor: Actor, goalId: string, org: OrgContext): Promise<GoalView> {
  const goal = await db.goal.findUnique({ where: { id: goalId }, include: goalInclude });
  if (!goal || !canSeeKpi(actor, goal.metricKey) || !canSeeGoal(actor, await goalRef(db, goal))) throw notFound("Objectif introuvable.");
  const [view] = await withMeasures(db, [goal], org.today);
  return view;
}

export async function createGoal(db: Db, actor: Actor, rawInput: CreateGoalInput) {
  const input = createGoalSchema.parse(rawInput);

  const ownerId = input.scope === "INDIVIDUAL" ? (input.ownerId ?? actor.id) : (input.ownerId ?? null);
  if (ownerId) {
    const owner = await db.member.findUnique({ where: { id: ownerId }, select: { id: true } });
    if (!owner) throw invalid("Responsable inconnu.");
  }
  if (input.teamId) {
    const team = await db.team.findUnique({ where: { id: input.teamId }, select: { id: true } });
    if (!team) throw invalid("Équipe inconnue.");
  }

  const ref = await goalRef(db, { scope: input.scope, teamId: input.teamId ?? null, role: input.role ?? null, ownerId });
  if (!canWriteGoal(actor, ref)) throw forbidden("Vous ne pouvez pas créer cet objectif.");

  if (input.parentId) {
    const parent = await db.goal.findUnique({ where: { id: input.parentId } });
    if (!parent || !canSeeGoal(actor, await goalRef(db, parent))) throw invalid("Objectif parent inconnu.");
  }
  if (input.metricKey) {
    const kpi = await db.kpi.findUnique({ where: { key: input.metricKey }, select: { key: true } });
    if (!kpi) throw invalid("KPI inconnu.");
  }

  return db.$transaction(async (tx) => {
    const goal = await tx.goal.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        scope: input.scope,
        period: input.period,
        startDate: dayKeyToDate(input.startDate),
        endDate: dayKeyToDate(input.endDate),
        metricKey: input.metricKey ?? null,
        target: input.target,
        current: input.current ?? 0,
        unit: input.unit ?? null,
        direction: input.direction,
        segment: input.segment ?? null,
        role: input.role ?? null,
        parentId: input.parentId ?? null,
        teamId: input.teamId ?? null,
        ownerId,
        createdById: actor.id,
      },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.GOAL_CREATED,
      entityType: "Goal",
      entityId: goal.id,
      metadata: { scope: goal.scope, period: goal.period, target: goal.target, metricKey: goal.metricKey },
      event: TeamEvent.GOAL_CREATED,
    });
    return goal;
  });
}

export async function updateGoal(db: Db, actor: Actor, goalId: string, rawInput: UpdateGoalInput) {
  const input = updateGoalSchema.parse(rawInput);
  const goal = await db.goal.findUnique({ where: { id: goalId } });
  if (!goal) throw notFound("Objectif introuvable.");
  const ref = await goalRef(db, goal);
  if (!canSeeGoal(actor, ref)) throw notFound("Objectif introuvable.");
  if (!canWriteGoal(actor, ref)) throw forbidden("Vous ne pouvez pas modifier cet objectif.");

  const startDate = input.startDate ? dayKeyToDate(input.startDate) : goal.startDate;
  const endDate = input.endDate ? dayKeyToDate(input.endDate) : goal.endDate;
  if (endDate < startDate) throw invalid("La fin doit suivre le début.");
  if (input.metricKey) {
    const kpi = await db.kpi.findUnique({ where: { key: input.metricKey }, select: { key: true } });
    if (!kpi) throw invalid("KPI inconnu.");
  }

  const completing = input.status === "COMPLETED" && goal.status !== "COMPLETED";

  return db.$transaction(async (tx) => {
    const updated = await tx.goal.update({
      where: { id: goalId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.target !== undefined ? { target: input.target } : {}),
        ...(input.current !== undefined ? { current: input.current } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.metricKey !== undefined ? { metricKey: input.metricKey } : {}),
        ...(input.segment !== undefined ? { segment: input.segment } : {}),
        startDate,
        endDate,
      },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.GOAL_UPDATED,
      entityType: "Goal",
      entityId: goalId,
      metadata: input as Prisma.InputJsonValue,
      ...(completing ? { event: TeamEvent.GOAL_COMPLETED } : {}),
    });
    return updated;
  });
}
