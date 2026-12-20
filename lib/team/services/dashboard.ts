import type { OrgContext } from "@/lib/team/context";
import { addDays, dayKeyToDate, monthRange, weekRange, zonedStartOfDay, type DayRange } from "@/lib/team/dates";
import type { Db } from "@/lib/team/db";
import { forbidden } from "@/lib/team/errors";
import { goalProgress, scorecard, type Health } from "@/lib/team/formulas";
import { canAccessCeoDashboard, type Actor } from "@/lib/team/rbac";
import { listBlockers } from "@/lib/team/services/blockers";
import { listGoals, type GoalView } from "@/lib/team/services/goals";
import { companyTotals } from "@/lib/team/services/kpis";
import { scorecardCountsFor, sumCounts, weekWindow } from "@/lib/team/services/members";

/**
 * Disposition du tableau de bord CEO : quelles clés KPI afficher dans quelle section.
 * Les cibles ne sont PAS ici : elles viennent des objectifs d'entreprise configurés.
 */
export const DASHBOARD_LAYOUT = {
  headline: [
    { key: "users_total", label: "Utilisateurs" },
    { key: "paying_users", label: "Payants" },
    { key: "revenue_total", label: "Chiffre d'affaires" },
  ],
  marketing: ["views", "qualified_leads", "registrations", "activation_rate"],
  partnerships: ["new_prospects", "calls", "meetings", "partnerships_advanced"],
  product: ["uptime", "critical_errors", "open_bugs", "scientific_incidents"],
} as const;

const ALL_TIME: DayRange = { start: "2000-01-01", end: "2999-12-31" };

export type AttentionItem = {
  tone: "red" | "orange" | "green";
  label: string;
  href: string;
};

export type TopItem = { id: string; title: string; detail: string; href: string; tone: "red" | "orange" | "green" };

export async function getCeoDashboard(db: Db, actor: Actor, org: OrgContext, now: Date = new Date()) {
  if (!canAccessCeoDashboard(actor)) throw forbidden();

  const today: DayRange = { start: org.today, end: org.today };
  const week = weekRange(org.today);
  const month = monthRange(org.today);

  const headlineKeys = DASHBOARD_LAYOUT.headline.map((item) => item.key);
  const sectionKeys = [...DASHBOARD_LAYOUT.marketing, ...DASHBOARD_LAYOUT.partnerships, ...DASHBOARD_LAYOUT.product];
  const allKeys = [...headlineKeys, ...sectionKeys];

  const recentSince = zonedStartOfDay(addDays(org.today, -6), org.timezone);

  const [
    kpis,
    totalsToday,
    totalsWeek,
    totalsMonth,
    totalsAll,
    goals,
    counts,
    blockedTasks,
    overdueTasks,
    openBlockers,
    criticalBlockers,
    missionsAtRisk,
    overdueP1,
    completedMissions,
    outcomeWins,
  ] = await Promise.all([
    db.kpi.findMany({ where: { key: { in: allKeys } }, select: { key: true, name: true, unit: true, lowerIsBetter: true } }),
    companyTotals(db, headlineKeys, today),
    companyTotals(db, headlineKeys, week),
    companyTotals(db, allKeys, month),
    companyTotals(db, headlineKeys, ALL_TIME),
    listGoals(db, actor, org, { activeOnly: true }),
    scorecardCountsFor(db, null, weekWindow(org), now),
    db.task.count({ where: { status: "BLOCKED" } }),
    db.task.count({ where: { status: { in: ["TODO", "IN_PROGRESS"] }, required: true, dueAt: { lt: now } } }),
    listBlockers(db, actor, { status: "OPEN", take: 3 }),
    db.blocker.count({ where: { status: "OPEN", priority: "CRITICAL" } }),
    db.mission.findMany({
      where: { status: { in: ["AT_RISK", "BLOCKED"] } },
      select: { id: true, title: true, status: true, deadline: true, owner: { select: { name: true } } },
      orderBy: [{ status: "desc" }, { deadline: "asc" }],
      take: 10,
    }),
    db.task.findMany({
      where: { priority: "P1_CRITICAL", status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] }, dueAt: { lt: now } },
      select: { id: true, title: true, dueAt: true, assignee: { select: { id: true, name: true } } },
      orderBy: { dueAt: "asc" },
      take: 5,
    }),
    db.mission.findMany({
      where: { status: "COMPLETED", completedAt: { gte: recentSince } },
      select: { id: true, title: true, result: true },
      orderBy: { completedAt: "desc" },
      take: 3,
    }),
    db.task.findMany({
      where: { outcomeAchieved: true, completedAt: { gte: recentSince }, actualOutcome: { not: null } },
      select: { id: true, title: true, actualOutcome: true, assignee: { select: { name: true } } },
      orderBy: { completedAt: "desc" },
      take: 3,
    }),
  ]);

  const kpiByKey = new Map(kpis.map((kpi) => [kpi.key, kpi]));

  /** Cible : objectif d'entreprise actif sur ce KPI (le plus long d'abord), et cible mensuelle éventuelle. */
  const companyGoals = goals.filter((goal) => goal.scope === "COMPANY" && goal.metricKey);
  const targetFor = (key: string, period?: GoalView["period"]) =>
    companyGoals.find((goal) => goal.metricKey === key && (!period || goal.period === period)) ?? null;

  const headline = DASHBOARD_LAYOUT.headline.map((item) => {
    const goal = targetFor(item.key, "YEAR") ?? targetFor(item.key);
    const monthGoal = targetFor(item.key, "MONTH");
    const total = totalsAll.get(item.key) ?? null;
    return {
      key: item.key,
      label: item.label,
      unit: kpiByKey.get(item.key)?.unit ?? null,
      today: totalsToday.get(item.key) ?? null,
      week: totalsWeek.get(item.key) ?? null,
      month: totalsMonth.get(item.key) ?? null,
      total,
      target: goal?.target ?? null,
      progress: goal ? goalProgress(goal.value, goal.target) : null,
      monthTarget: monthGoal?.target ?? null,
      monthProgress: monthGoal ? goalProgress(monthGoal.value, monthGoal.target) : null,
    };
  });

  const section = (keys: readonly string[]) =>
    keys.map((key) => ({
      key,
      label: kpiByKey.get(key)?.name ?? key,
      unit: kpiByKey.get(key)?.unit ?? null,
      lowerIsBetter: kpiByKey.get(key)?.lowerIsBetter ?? false,
      month: totalsMonth.get(key) ?? null,
    }));

  const team = scorecard(sumCounts(counts.values()));

  // Objectifs en difficulté, du plus en retard au moins en retard.
  const riskOrder: Record<Health, number> = { OFF_TRACK: 0, AT_RISK: 1, ON_TRACK: 2, DONE: 3, NONE: 4 };
  const goalsAtRisk = goals
    .filter((goal) => goal.health === "OFF_TRACK" || goal.health === "AT_RISK")
    .sort((a, b) => riskOrder[a.health] - riskOrder[b.health] || (a.progress ?? 0) - (b.progress ?? 0));
  const goalsDone = goals.filter((goal) => goal.health === "DONE");

  // ATTENTION TODAY — synthèse en une ligne par signal.
  const attention: AttentionItem[] = [];
  if (criticalBlockers > 0) {
    attention.push({ tone: "red", label: `${criticalBlockers} blocage(s) critique(s)`, href: "/team/blockers?priority=CRITICAL" });
  }
  const blockedMissions = missionsAtRisk.filter((mission) => mission.status === "BLOCKED").length;
  if (blockedMissions > 0) {
    attention.push({ tone: "red", label: `${blockedMissions} mission(s) bloquée(s)`, href: "/team/missions?filter=BLOCKED" });
  }
  const riskyMissions = missionsAtRisk.length - blockedMissions;
  if (riskyMissions > 0) {
    attention.push({ tone: "orange", label: `${riskyMissions} mission(s) à risque`, href: "/team/missions?filter=AT_RISK" });
  }
  for (const item of headline) {
    if (item.monthProgress !== null && item.monthProgress < 100) {
      attention.push({
        tone: item.monthProgress >= 75 ? "green" : "orange",
        label: `${item.label} à ${item.monthProgress} % de l'objectif mensuel`,
        href: "/team/kpis",
      });
    }
  }
  if (goalsAtRisk.length > 0) {
    attention.push({ tone: "orange", label: `${goalsAtRisk.length} objectif(s) sous le rythme attendu`, href: "/team/goals" });
  }
  const newUsersToday = totalsToday.get("users_total");
  if (newUsersToday) {
    attention.push({ tone: "green", label: `${newUsersToday} nouveaux utilisateurs aujourd'hui`, href: "/team/kpis" });
  }

  const priorities: TopItem[] = [
    ...missionsAtRisk
      .filter((mission) => mission.status === "BLOCKED")
      .map((mission) => ({
        id: `m-${mission.id}`,
        title: mission.title,
        detail: `Mission bloquée · ${mission.owner.name}`,
        href: `/team/missions/${mission.id}`,
        tone: "red" as const,
      })),
    ...overdueP1.map((task) => ({
      id: `t-${task.id}`,
      title: task.title,
      detail: `P1 en retard · ${task.assignee.name}`,
      href: `/team/members/${task.assignee.id}`,
      tone: "red" as const,
    })),
    ...missionsAtRisk
      .filter((mission) => mission.status === "AT_RISK")
      .map((mission) => ({
        id: `m-${mission.id}`,
        title: mission.title,
        detail: `Mission à risque · ${mission.owner.name}`,
        href: `/team/missions/${mission.id}`,
        tone: "orange" as const,
      })),
  ].slice(0, 3);

  const risks: TopItem[] = goalsAtRisk.slice(0, 3).map((goal) => ({
    id: goal.id,
    title: goal.title,
    detail: `${goal.progress ?? 0} % · ${goal.health === "OFF_TRACK" ? "hors trajectoire" : "à risque"}`,
    href: "/team/goals",
    tone: goal.health === "OFF_TRACK" ? "red" : "orange",
  }));

  const wins: TopItem[] = [
    ...completedMissions.map((mission) => ({
      id: `m-${mission.id}`,
      title: mission.title,
      detail: mission.result ?? "Mission terminée",
      href: `/team/missions/${mission.id}`,
      tone: "green" as const,
    })),
    ...goalsDone.map((goal) => ({
      id: `g-${goal.id}`,
      title: goal.title,
      detail: "Objectif atteint",
      href: "/team/goals",
      tone: "green" as const,
    })),
    ...outcomeWins.map((task) => ({
      id: `t-${task.id}`,
      title: task.actualOutcome ?? task.title,
      detail: `${task.title} · ${task.assignee.name}`,
      href: "/team/reports",
      tone: "green" as const,
    })),
  ].slice(0, 3);

  return {
    today: org.today,
    monthStart: dayKeyToDate(month.start),
    headline,
    marketing: section(DASHBOARD_LAYOUT.marketing),
    partnerships: section(DASHBOARD_LAYOUT.partnerships),
    product: section(DASHBOARD_LAYOUT.product),
    team: { score: team, blockedTasks, overdueTasks },
    attention,
    priorities,
    blockers: openBlockers,
    risks,
    wins,
    totals: { goalsAtRisk: goalsAtRisk.length, missionsAtRisk: missionsAtRisk.length, criticalBlockers },
  };
}

export type CeoDashboard = Awaited<ReturnType<typeof getCeoDashboard>>;
