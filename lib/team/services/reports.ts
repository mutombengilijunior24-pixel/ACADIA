import type { Prisma, TeamRole } from "@/lib/generated/team/client";
import { AuditAction, TeamEvent, record } from "@/lib/team/audit";
import { managedMemberIds, type OrgContext } from "@/lib/team/context";
import {
  addDays,
  dateToDayKey,
  dayKeyToDate,
  monthKeyRange,
  weekKeyRange,
  zonedStartOfDay,
} from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid } from "@/lib/team/errors";
import { scorecard, variance } from "@/lib/team/formulas";
import {
  canSeeKpi,
  canSeeReview,
  canWriteReview,
  parseReviewScopeKey,
  reviewScopeKey,
  type Actor,
  type MemberRef,
  type ReviewScope,
} from "@/lib/team/rbac";
import { measureMany } from "@/lib/team/services/kpis";
import { scorecardCountsFor, sumCounts } from "@/lib/team/services/members";
import {
  dailyReportSchema,
  monthlyReviewSchema,
  weeklyReviewSchema,
  type DailyReportInput,
  type MonthlyReviewInput,
  type WeeklyReviewInput,
} from "@/lib/team/validation";

export type ReportFilter = { teamId?: string; role?: TeamRole; memberId?: string };

/** Personnes dont l'acteur peut lire les rapports, filtrées (équipe / rôle / personne). */
async function reportableMembers(db: DbClient, actor: Actor, filter: ReportFilter) {
  const restricted =
    actor.role === "CEO" || actor.role === "HR"
      ? null
      : [...new Set([actor.id, ...(await managedMemberIds(db, actor))])];

  return db.member.findMany({
    where: {
      AND: [
        { active: true },
        restricted ? { id: { in: restricted } } : {},
        filter.memberId ? { id: filter.memberId } : {},
        filter.role ? { role: filter.role } : {},
        filter.teamId ? { memberships: { some: { teamId: filter.teamId } } } : {},
      ],
    },
    select: { id: true, name: true, role: true, memberships: { select: { teamId: true } } },
    orderBy: { name: "asc" },
    take: 500,
  });
}

// ------------------------------------------------------------
// Daily report
// ------------------------------------------------------------

export async function submitDailyReport(db: Db, actor: Actor, rawInput: DailyReportInput, org: OrgContext) {
  const input = dailyReportSchema.parse(rawInput);
  const date = input.date ?? org.today;
  // Saisie du jour, ou rattrapage de la veille uniquement.
  if (date !== org.today && date !== addDays(org.today, -1)) {
    throw invalid("Le rapport ne peut concerner qu'aujourd'hui ou hier.");
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.dailyReport.findUnique({
      where: { memberId_date: { memberId: actor.id, date: dayKeyToDate(date) } },
      select: { id: true },
    });

    const data = {
      yesterdayResult: input.yesterdayResult ?? null,
      todayPriority: input.todayPriority ?? null,
      activities: input.activities as Prisma.InputJsonValue,
      results: input.results as Prisma.InputJsonValue,
      blocker: input.blocker ?? null,
      tomorrowPriority: input.tomorrowPriority ?? null,
    };

    const report = await tx.dailyReport.upsert({
      where: { memberId_date: { memberId: actor.id, date: dayKeyToDate(date) } },
      create: { memberId: actor.id, date: dayKeyToDate(date), ...data },
      update: data,
    });

    await record(tx, {
      actorId: actor.id,
      action: AuditAction.DAILY_REPORT_SUBMITTED,
      entityType: "DailyReport",
      entityId: report.id,
      metadata: { date, updated: !!existing },
      ...(existing ? {} : { event: TeamEvent.DAILY_REPORT_SUBMITTED }),
    });

    return report;
  });
}

export async function getOwnDailyReport(db: DbClient, actor: Actor, date: string) {
  return db.dailyReport.findUnique({ where: { memberId_date: { memberId: actor.id, date: dayKeyToDate(date) } } });
}

export async function listDailyReports(db: DbClient, actor: Actor, date: string, filter: ReportFilter = {}) {
  const members = await reportableMembers(db, actor, filter);
  const reports = await db.dailyReport.findMany({
    where: { date: dayKeyToDate(date), memberId: { in: members.map((member) => member.id) } },
    include: { member: { select: { id: true, name: true, role: true } } },
    orderBy: { submittedAt: "asc" },
  });
  const submittedIds = new Set(reports.map((report) => report.memberId));
  return {
    submitted: reports,
    missing: members.filter((member) => !submittedIds.has(member.id)).map(({ id, name, role }) => ({ id, name, role })),
  };
}

/** Tendance de soumission sur les N derniers jours (taux de rapports reçus). */
export async function dailyReportTrend(db: DbClient, actor: Actor, today: string, days = 7, filter: ReportFilter = {}) {
  const members = await reportableMembers(db, actor, filter);
  const start = addDays(today, -(days - 1));
  const rows = await db.dailyReport.groupBy({
    by: ["date"],
    where: {
      date: { gte: dayKeyToDate(start), lte: dayKeyToDate(today) },
      memberId: { in: members.map((member) => member.id) },
    },
    _count: { _all: true },
  });
  return Array.from({ length: days }, (_, index) => {
    const day = addDays(start, index);
    const submitted = rows.find((row) => dateToDayKey(row.date) === day)?._count._all ?? 0;
    return { day, submitted, expected: members.length };
  });
}

// ------------------------------------------------------------
// Weekly review
// ------------------------------------------------------------

export type ReviewLine = {
  label: string;
  target: number;
  actual: number;
  variance: number;
  comment: string | null;
  nextAction: string | null;
};

/** Brouillon pré-rempli : cibles vs réalisé des compteurs de la semaine. */
export async function weeklyDraftLines(db: DbClient, memberId: string, weekKey: string): Promise<ReviewLine[]> {
  const range = weekKeyRange(weekKey);
  const dayKeys = Array.from({ length: 7 }, (_, index) => addDays(range.start, index));
  const tasks = await db.task.findMany({
    where: { assigneeId: memberId, kind: "COUNTER", status: { not: "CANCELLED" }, periodKey: { in: [...dayKeys, weekKey] } },
    select: { title: true, metricKey: true, target: true, progress: true },
  });

  const lines = new Map<string, { label: string; target: number; actual: number }>();
  for (const task of tasks) {
    const key = task.metricKey ?? task.title;
    const line = lines.get(key) ?? { label: task.title, target: 0, actual: 0 };
    line.target += task.target;
    line.actual += task.progress;
    lines.set(key, line);
  }
  return [...lines.values()].map((line) => ({
    ...line,
    variance: variance(line.target, line.actual),
    comment: null,
    nextAction: null,
  }));
}

function toScope(actor: Actor, input: { kind: "member" } | { kind: "team"; teamId: string } | { kind: "company" }): ReviewScope {
  if (input.kind === "member") return { kind: "member", memberId: actor.id };
  return input;
}

export async function submitWeeklyReview(db: Db, actor: Actor, rawInput: WeeklyReviewInput) {
  const input = weeklyReviewSchema.parse(rawInput);
  const scope = toScope(actor, input.scope);
  if (!canWriteReview(actor, scope)) throw forbidden("Vous ne pouvez pas soumettre cette revue.");
  if (scope.kind === "team") {
    const team = await db.team.findUnique({ where: { id: scope.teamId }, select: { id: true } });
    if (!team) throw invalid("Équipe inconnue.");
  }

  const scopeKey = reviewScopeKey(scope);
  const lines = input.lines.map((line) => ({ ...line, variance: variance(line.target, line.actual) }));
  const data = {
    authorId: actor.id,
    lines: lines as Prisma.InputJsonValue,
    wins: input.wins ?? null,
    blockers: input.blockers ?? null,
    learning: input.learning ?? null,
    nextWeek: input.nextWeek ?? null,
  };

  return db.$transaction(async (tx) => {
    const review = await tx.weeklyReview.upsert({
      where: { scopeKey_weekKey: { scopeKey, weekKey: input.weekKey } },
      create: { scopeKey, weekKey: input.weekKey, ...data },
      update: data,
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.WEEKLY_REVIEW_SUBMITTED,
      entityType: "WeeklyReview",
      entityId: review.id,
      metadata: { scopeKey, weekKey: input.weekKey },
      event: TeamEvent.WEEKLY_REVIEW_SUBMITTED,
    });
    return review;
  });
}

async function visibleReviews<T extends { scopeKey: string; authorId: string }>(db: DbClient, actor: Actor, reviews: T[]) {
  const authorIds = [...new Set(reviews.map((review) => review.authorId))];
  const authors = await db.member.findMany({
    where: { id: { in: authorIds } },
    select: { id: true, name: true, memberships: { select: { teamId: true } } },
  });
  const refs = new Map<string, MemberRef & { name: string }>(
    authors.map((author) => [author.id, { id: author.id, name: author.name, teamIds: author.memberships.map((m) => m.teamId) }]),
  );

  return reviews
    .map((review) => ({ review, scope: parseReviewScopeKey(review.scopeKey), author: refs.get(review.authorId) ?? null }))
    .filter((entry) => entry.scope && canSeeReview(actor, entry.scope, entry.author))
    .map((entry) => ({ ...entry.review, scope: entry.scope as ReviewScope, authorName: entry.author?.name ?? "—" }));
}

export async function listWeeklyReviews(db: DbClient, actor: Actor, weekKey: string, filter: ReportFilter = {}) {
  const members = await reportableMembers(db, actor, filter);
  const memberKeys = members.map((member) => `member:${member.id}`);
  const reviews = await db.weeklyReview.findMany({
    where: {
      weekKey,
      OR: [{ scopeKey: { in: memberKeys } }, { scopeKey: { startsWith: "team:" } }, { scopeKey: "company" }],
    },
    orderBy: { submittedAt: "asc" },
  });
  const visible = await visibleReviews(db, actor, reviews);
  const submitted = new Set(visible.map((review) => review.scopeKey));
  return {
    reviews: visible,
    missing: members.filter((member) => !submitted.has(`member:${member.id}`)).map(({ id, name, role }) => ({ id, name, role })),
  };
}

// ------------------------------------------------------------
// Monthly review
// ------------------------------------------------------------

export async function monthlyMetrics(db: DbClient, actor: Actor, monthKey: string, org: OrgContext, now: Date = new Date()) {
  const range = monthKeyRange(monthKey);
  const kpis = (
    await db.kpi.findMany({
      where: { enabled: true },
      orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
      select: { key: true, name: true, category: true, unit: true },
    })
  ).filter((kpi) => canSeeKpi(actor, kpi.key));
  const values = await measureMany(
    db,
    kpis.map((kpi) => ({ kpiKey: kpi.key, range, dimension: { kind: "COMPANY" as const } })),
  );
  const window = {
    from: zonedStartOfDay(range.start, org.timezone),
    to: zonedStartOfDay(addDays(range.end, 1), org.timezone),
  };
  const counts = await scorecardCountsFor(db, null, window, now);
  return {
    kpis: kpis.map((kpi, index) => ({ ...kpi, value: values[index] })),
    team: scorecard(sumCounts(counts.values())),
  };
}

export async function submitMonthlyReview(db: Db, actor: Actor, rawInput: MonthlyReviewInput, org: OrgContext) {
  const input = monthlyReviewSchema.parse(rawInput);
  const scope = toScope(actor, input.scope);
  if (!canWriteReview(actor, scope)) throw forbidden("Vous ne pouvez pas soumettre cette revue.");

  const scopeKey = reviewScopeKey(scope);
  const metrics = await monthlyMetrics(db, actor, input.monthKey, org);
  const data = {
    authorId: actor.id,
    metrics: metrics as unknown as Prisma.InputJsonValue,
    whatWorked: input.whatWorked,
    whatFailed: input.whatFailed,
    learned: input.learned,
    changesNext: input.changesNext,
  };

  return db.$transaction(async (tx) => {
    const review = await tx.monthlyReview.upsert({
      where: { scopeKey_monthKey: { scopeKey, monthKey: input.monthKey } },
      create: { scopeKey, monthKey: input.monthKey, ...data },
      update: data,
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.MONTHLY_REVIEW_SUBMITTED,
      entityType: "MonthlyReview",
      entityId: review.id,
      metadata: { scopeKey, monthKey: input.monthKey },
    });
    return review;
  });
}

export async function listMonthlyReviews(db: DbClient, actor: Actor, monthKey: string) {
  const reviews = await db.monthlyReview.findMany({ where: { monthKey }, orderBy: { submittedAt: "asc" } });
  // La revue d'entreprise fige les indicateurs vus par le CEO : les recettes en sont retirées pour les autres.
  return visibleReviews(db, actor, reviews.map((review) => ({ ...review, metrics: metricsFor(actor, review.metrics) })));
}

function metricsFor(actor: Actor, metrics: Prisma.JsonValue): Prisma.JsonValue {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics) || !Array.isArray(metrics.kpis)) return metrics;
  const kpis = metrics.kpis.filter((kpi) => !!kpi && typeof kpi === "object" && !Array.isArray(kpi) && canSeeKpi(actor, String(kpi.key ?? "")));
  return { ...metrics, kpis };
}
