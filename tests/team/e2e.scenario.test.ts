/**
 * Scénario E2E principal (§66) joué de bout en bout sur la couche services,
 * contre une vraie base Postgres (PGlite) initialisée par la migration de production.
 * Les vérifications navigateur / mobile ne sont pas couvertes ici (voir rapport).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/team/rbac";
import { applyBlockerAction, createBlocker, listBlockers } from "@/lib/team/services/blockers";
import { getCeoDashboard } from "@/lib/team/services/dashboard";
import { createGoal, listGoals } from "@/lib/team/services/goals";
import { recordKpiValue } from "@/lib/team/services/kpis";
import { listTeamOverview } from "@/lib/team/services/members";
import { applyMissionAction, createMission, getMission, listMissions } from "@/lib/team/services/missions";
import {
  listDailyReports,
  listMonthlyReviews,
  listWeeklyReviews,
  submitDailyReport,
  submitMonthlyReview,
  submitWeeklyReview,
  weeklyDraftLines,
} from "@/lib/team/services/reports";
import {
  addEvidence,
  applyTaskAction,
  createTask,
  generateTasksForEveryone,
  listNotifications,
  listTodayTasks,
} from "@/lib/team/services/tasks";

import { NOW, ORG, createTestDb, makeMember, makeTeam, type TestDb, destroyTestDb } from "./helpers";

let db: TestDb;
let ceo: Actor;
let brand: Actor;
let business: Actor;
let cto: Actor;
let missionId: string;

beforeAll(async () => {
  db = await createTestDb();
  const growth = await makeTeam(db, "Growth");
  const tech = await makeTeam(db, "Tech");
  ceo = await makeMember(db, "CEO", { name: "CEO" });
  brand = await makeMember(db, "BRAND_CREATOR", { teams: [growth.id], name: "Brand" });
  business = await makeMember(db, "BUSINESS_DEVELOPMENT", { teams: [growth.id], name: "Business" });
  cto = await makeMember(db, "CTO", { leads: [tech.id], name: "CTO" });
});

afterAll(async () => {
  await destroyTestDb(db);
});

describe("Scénario 1 — CEO", () => {
  it("voit les objectifs et crée la mission « Lancement Questionnaire »", async () => {
    await createGoal(db, ceo, {
      title: "1 000 utilisateurs payants",
      scope: "COMPANY",
      period: "YEAR",
      startDate: "2026-10-01",
      endDate: "2027-09-30",
      metricKey: "paying_users",
      target: 1000,
    });
    await createGoal(db, ceo, {
      title: "CA octobre",
      scope: "COMPANY",
      period: "MONTH",
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      metricKey: "revenue_total",
      target: 2000,
      unit: "USD",
    });

    const goals = await listGoals(db, ceo, ORG, { activeOnly: true });
    expect(goals.map((goal) => goal.title)).toContain("1 000 utilisateurs payants");

    const mission = await createMission(db, ceo, {
      title: "Lancement Questionnaire",
      objective: "100 utilisateurs créent leur premier questionnaire",
      metricKey: "users_activated",
      targetValue: 100,
      startDate: "2026-10-01",
      deadline: "2026-10-31",
      status: "ACTIVE",
      members: [
        { memberId: brand.id, contribution: "10 vidéos, 20 clips, 5 créateurs" },
        { memberId: business.id, contribution: "50 prospects, 15 appels, 10 démos" },
        { memberId: cto.id, contribution: "Landing, tracking, paiement, tests" },
      ],
      milestones: ["Landing en ligne", "Tracking validé"],
    });
    missionId = mission.id;

    for (const actor of [brand, business, cto]) {
      const notifications = await listNotifications(db, actor);
      expect(notifications.some((notification) => notification.type === "MISSION_ASSIGNED")).toBe(true);
    }
  });
});

describe("Génération du matin", () => {
  it("tous les membres reçoivent leurs tâches du rôle", async () => {
    const result = await generateTasksForEveryone(db, ORG, null);
    expect(result.members).toBe(4);
    expect(result.created).toBeGreaterThan(20);
  });
});

describe("Scénario 2 — Brand", () => {
  it("voit hooks, vidéos, clips, créateurs ; réalise, prouve, complète", async () => {
    const today = await listTodayTasks(db, brand.id, ORG);
    const byMetric = (key: string) => today.find((task) => task.metricKey === key)!;
    expect(byMetric("hooks").target).toBe(5);
    expect(byMetric("videos").target).toBe(2);
    expect(byMetric("clips").target).toBe(5);
    expect(byMetric("creator_contacts").target).toBe(5);

    await applyTaskAction(db, brand, byMetric("hooks").id, { action: "setProgress", value: 5 }, ORG);
    const videos = byMetric("videos");
    await applyTaskAction(db, brand, videos.id, { action: "increment", delta: 1 }, ORG);
    await addEvidence(db, brand, videos.id, { type: "LINK", url: "https://www.tiktok.com/@acadia/video/1" });
    const done = await applyTaskAction(db, brand, videos.id, { action: "increment", delta: 1 }, ORG);
    expect(done.status).toBe("COMPLETED");

    // Tâche de mission avec résultat mesuré.
    const { task } = await createTask(
      db,
      brand,
      { title: "Vidéo lancement questionnaire", missionId, expectedOutcome: "50 inscriptions" },
      ORG,
    );
    await applyTaskAction(
      db,
      brand,
      task.id,
      { action: "complete", actualOutcome: "62 inscriptions", outcomeAchieved: true },
      ORG,
    );
  });
});

describe("Scénario 3 — Business", () => {
  it("met à jour ses compteurs, ajoute un rendez-vous et crée une proposition", async () => {
    const today = await listTodayTasks(db, business.id, ORG);
    const byMetric = (key: string) => today.find((task) => task.metricKey === key)!;
    expect(byMetric("new_prospects").target).toBe(10);
    expect(byMetric("followups").target).toBe(5);
    expect(byMetric("calls").target).toBe(3);
    expect(byMetric("meetings").target).toBe(2);

    for (let i = 0; i < 7; i += 1) {
      await applyTaskAction(db, business, byMetric("new_prospects").id, { action: "increment", delta: 1 }, ORG);
    }
    await applyTaskAction(db, business, byMetric("calls").id, { action: "setProgress", value: 2 }, ORG);
    const meeting = await applyTaskAction(db, business, byMetric("meetings").id, { action: "increment", delta: 1 }, ORG);
    await addEvidence(db, business, meeting.id, { type: "CRM_RECORD", note: "RDV doyen Faculté de Médecine UNILU" });

    const proposal = today.find((task) => task.metricKey === "proposals")!;
    await applyTaskAction(
      db,
      business,
      proposal.id,
      { action: "complete", actualOutput: "Proposition envoyée à l'UPL", outputAchieved: true },
      ORG,
    );
  });
});

describe("Scénario 4 — CTO", () => {
  it("termine sa priorité avec preuve", async () => {
    const today = await listTodayTasks(db, cto.id, ORG);
    expect(today.map((task) => task.title)).toEqual(
      expect.arrayContaining(["Monitoring système", "Avancer une priorité produit", "Cas / tests vérifiés"]),
    );
    const priority = today.find((task) => task.title === "Avancer une priorité produit")!;
    await addEvidence(db, cto, priority.id, { type: "PRODUCT_RECORD", note: "Tracking questionnaire livré + tests verts" });
    await applyTaskAction(db, cto, priority.id, { action: "complete", outputAchieved: true }, ORG);
    await recordKpiValue(db, cto, { kpiKey: "uptime", date: ORG.today, value: 99.9 });
  });
});

describe("Scénario 5 — Blocage", () => {
  it("Brand déclare, le CEO voit, assigne puis le blocage est résolu", async () => {
    const blocker = await createBlocker(
      db,
      brand,
      { title: "J'attends les logos de l'université", priority: "HIGH", missionId },
      ORG,
    );
    const seenByCeo = await listBlockers(db, ceo, { status: "OPEN" });
    expect(seenByCeo[0]).toMatchObject({ id: blocker.id, reporter: { name: "Brand" } });

    await applyBlockerAction(db, ceo, blocker.id, { action: "assign", responsibleId: business.id });
    await applyBlockerAction(db, business, blocker.id, { action: "resolve", resolution: "Logos obtenus auprès du service com UNILU" });
    expect(await listBlockers(db, ceo, { status: "OPEN" })).toHaveLength(0);
  });
});

describe("Scénario 6 — Revues et dashboard", () => {
  it("tous soumettent leur daily report", async () => {
    for (const actor of [ceo, brand, business, cto]) {
      await submitDailyReport(db, actor, { todayPriority: "Lancement questionnaire", results: { leads: 2, meetings: 1, payments: 0, outputs: 1, bugsResolved: 0, partnerships: 0 } }, ORG);
    }
    // Ré-soumission = mise à jour, pas de doublon.
    await submitDailyReport(db, brand, { todayPriority: "Montage" }, ORG);
    const reports = await listDailyReports(db, ceo, ORG.today);
    expect(reports.submitted).toHaveLength(4);
    expect(reports.missing).toHaveLength(0);
  });

  it("weekly review pré-remplie cible / réalisé / écart", async () => {
    const lines = await weeklyDraftLines(db, business.id, "2026-W41");
    const prospects = lines.find((line) => line.label === "Nouveaux prospects qualifiés")!;
    expect(prospects).toMatchObject({ target: 10, actual: 7, variance: -3 });

    await submitWeeklyReview(db, business, {
      weekKey: "2026-W41",
      lines: lines.map((line) => ({ ...line, comment: line.label === prospects.label ? "2 jours consacrés à la Masterclass" : null })),
      wins: "RDV Faculté de Médecine",
      learning: "Les doyens répondent mieux le matin",
      nextWeek: "Rattraper 10 prospects lundi",
    });
    await submitWeeklyReview(db, ceo, { scope: { kind: "company" }, weekKey: "2026-W41", wins: "Mission lancée" });
    const { reviews, missing } = await listWeeklyReviews(db, ceo, "2026-W41");
    expect(reviews.map((review) => review.scopeKey)).toEqual(expect.arrayContaining([`member:${business.id}`, "company"]));
    expect(missing.map((member) => member.id)).toContain(brand.id);
  });

  it("monthly review avec les 4 questions obligatoires", async () => {
    await expect(
      submitMonthlyReview(db, ceo, { monthKey: "2026-10", whatWorked: "", whatFailed: "x", learned: "x", changesNext: "x" }, ORG),
    ).rejects.toThrow();
    await submitMonthlyReview(
      db,
      ceo,
      {
        monthKey: "2026-10",
        whatWorked: "Vidéos courtes",
        whatFailed: "Emailing",
        learned: "Les délégués de classe convertissent",
        changesNext: "Programme ambassadeurs",
      },
      ORG,
    );
    const reviews = await listMonthlyReviews(db, brand, "2026-10");
    expect(reviews).toHaveLength(1);
  });

  it("le dashboard CEO reflète activités, outputs et outcomes", async () => {
    await recordKpiValue(db, ceo, { kpiKey: "users_total", date: ORG.today, value: 124 });
    await recordKpiValue(db, ceo, { kpiKey: "paying_users", date: ORG.today, value: 18 });
    await recordKpiValue(db, ceo, { kpiKey: "revenue_total", date: ORG.today, value: 1440 });
    await recordKpiValue(db, ceo, { kpiKey: "users_activated", date: ORG.today, value: 42 });

    const dashboard = await getCeoDashboard(db, ceo, ORG, NOW);
    const users = dashboard.headline.find((item) => item.key === "users_total")!;
    const paying = dashboard.headline.find((item) => item.key === "paying_users")!;
    const revenue = dashboard.headline.find((item) => item.key === "revenue_total")!;
    expect(users.today).toBe(124);
    expect(paying).toMatchObject({ today: 18, total: 18, target: 1000 });
    expect(revenue).toMatchObject({ month: 1440, monthTarget: 2000, monthProgress: 72 });
    expect(dashboard.attention.map((item) => item.label)).toEqual(
      expect.arrayContaining(["Chiffre d'affaires à 72 % de l'objectif mensuel", "124 nouveaux utilisateurs aujourd'hui"]),
    );

    const prospects = dashboard.partnerships.find((item) => item.key === "new_prospects")!;
    expect(prospects.month).toBe(7);
    expect(dashboard.product.find((item) => item.key === "uptime")!.month).toBe(99.9);
    expect(dashboard.wins.some((win) => win.title === "62 inscriptions")).toBe(true);
    expect(dashboard.team.score.execution.rate).not.toBeNaN();

    const mission = await getMission(db, ceo, missionId, ORG);
    expect(mission).toMatchObject({ value: 42, progress: 42 });
    expect(mission.evidence.length).toBe(0);
    await applyMissionAction(db, ceo, missionId, { action: "update", status: "AT_RISK" });
    const atRisk = await listMissions(db, ceo, "AT_RISK", ORG);
    expect(atRisk.map((entry) => entry.id)).toContain(missionId);

    const overview = await listTeamOverview(db, ceo, ORG, NOW);
    expect(overview.rows).toHaveLength(4);
    expect(overview.rows.every((row) => row.lastReport === ORG.today)).toBe(true);

    // Traçabilité complète.
    const actions = new Set((await db.auditLog.findMany({ select: { action: true } })).map((entry) => entry.action));
    for (const action of [
      "GOAL_CREATED",
      "MISSION_CREATED",
      "TASK_CREATED",
      "TASK_COMPLETED",
      "EVIDENCE_ADDED",
      "BLOCKER_CREATED",
      "BLOCKER_RESOLVED",
      "DAILY_REPORT_SUBMITTED",
      "WEEKLY_REVIEW_SUBMITTED",
      "MONTHLY_REVIEW_SUBMITTED",
    ]) {
      expect(actions.has(action)).toBe(true);
    }
    // Un seul événement produit par daily report (la ré-soumission ne compte pas).
    expect(await db.productEvent.count({ where: { name: "TEAM_DAILY_REPORT_SUBMITTED" } })).toBe(4);
  });
});
