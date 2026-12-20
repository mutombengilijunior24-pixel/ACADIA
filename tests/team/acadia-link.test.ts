/**
 * Liaison Team OS ↔ chiffres réels d'ACADIA : calcul des lignes, relève répétée,
 * paiement annulé, double compte interdit, recettes réservées au CEO.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { acadiaKpiRows, linkedKpiKeys, segmentOf, syncAcadiaKpis, type AcadiaFacts } from "@/lib/team/acadia";
import { getCeoDashboard } from "@/lib/team/services/dashboard";
import { getGoal, listGoals } from "@/lib/team/services/goals";
import { applyTaskMetricDelta, kpiSummary, recordKpiValue } from "@/lib/team/services/kpis";
import { listMonthlyReviews, submitMonthlyReview } from "@/lib/team/services/reports";
import { seedCompanyGoals } from "@/lib/team/seedConfig";
import type { Actor } from "@/lib/team/rbac";

import { createTestDb, destroyTestDb, makeMember, NOW, ORG, type TestDb } from "./helpers";

const facts = (over: Partial<AcadiaFacts> = {}): AcadiaFacts => ({
  accounts: [{ day: "2026-10-05", institution: null, count: 4 }, { day: "2026-10-07", institution: null, count: 2 }],
  students: [
    { day: "2026-10-05", institution: "UNILU — Université de Lubumbashi", count: 2 },
    { day: "2026-10-05", institution: "unilu", count: 1 },
    { day: "2026-10-07", institution: null, count: 1 },
  ],
  activated: [{ day: "2026-10-06", institution: "UNILU", count: 2 }],
  published: [{ day: "2026-10-06", institution: null, count: 1 }],
  answers: [{ day: "2026-10-07", institution: null, count: 30 }],
  payments: [
    { payer: "a", usd: 3.79, day: "2026-10-06", institution: "UNILU" },
    { payer: "a", usd: 14.99, day: "2026-10-07", institution: "UNILU" },
    { payer: "b", usd: 3.79, day: "2026-10-07", institution: null },
  ],
  ...over,
});
const month = { start: "2026-10-01", end: "2026-10-31" };
const company = { kind: "COMPANY" as const };

let db: TestDb;
let ceo: Actor;
let creator: Actor;
let hr: Actor;
const value = async (actor: Actor, key: string, dimension: Parameters<typeof kpiSummary>[2]["dimension"] = company) =>
  (await kpiSummary(db, actor, { range: month, dimension })).find((row) => row.key === key)?.value;

beforeAll(async () => {
  db = await createTestDb();
  ceo = await makeMember(db, "CEO");
  creator = await makeMember(db, "BRAND_CREATOR");
  hr = await makeMember(db, "HR");
  await seedCompanyGoals(db);
});
afterAll(() => destroyTestDb(db));

describe("universités", () => {
  it("reconnaît l'université quelle que soit l'écriture", () => {
    expect(segmentOf("UNILU — Université de Lubumbashi")).toBe("UNILU");
    expect(segmentOf("Université de Lubumbashi")).toBe("UNILU");
    expect(segmentOf("Unilu, faculté d'économie")).toBe("UNILU");
    expect(segmentOf("UNIKOL", ["UNIKOL"])).toBe("UNIKOL");
    expect(segmentOf("Mon école")).toBeNull();
    expect(segmentOf(null)).toBeNull();
  });
});

describe("calcul des lignes", () => {
  it("compte une seule fois l'étudiant qui paie deux fois", () => {
    const rows = acadiaKpiRows(facts(), ORG.today);
    const sum = (key: string) => rows.filter((r) => r.kpiKey === key).reduce((t, r) => t + r.value, 0);
    expect(sum("paying_users")).toBe(2);
    expect(Math.round(sum("revenue_total") * 100)).toBe(2257);
    const today = (key: string) => rows.find((r) => r.kpiKey === key && r.day === ORG.today)?.value;
    expect(today("average_revenue_per_payer")).toBe(11.29);
    expect(today("repeat_purchase_rate")).toBe(50);
    expect(today("activation_rate")).toBe(50);
  });

  it("sans aucun paiement : zéro vente, et aucun ratio inventé", () => {
    const rows = acadiaKpiRows(facts({ payments: [], students: [], activated: [] }), ORG.today);
    expect(rows.find((r) => r.kpiKey === "revenue_total")).toMatchObject({ day: ORG.today, value: 0 });
    expect(rows.some((r) => ["average_revenue_per_payer", "repeat_purchase_rate", "activation_rate"].includes(r.kpiKey))).toBe(false);
  });
});

describe("relève dans le Team OS", () => {
  it("avant la liaison, la saisie manuelle reste possible", async () => {
    await expect(recordKpiValue(db, ceo, { kpiKey: "institutions_reached", date: ORG.today, value: 1 })).resolves.toBeTruthy();
    expect((await linkedKpiKeys(db)).size).toBe(0);
  });

  it("alimente KPI, campagnes, objectifs et tableau de bord", async () => {
    await syncAcadiaKpis(db, facts(), ORG.today);
    expect(await value(ceo, "registrations")).toBe(6);
    expect(await value(ceo, "users_total")).toBe(4);
    expect(await value(ceo, "paying_users")).toBe(2);
    expect(await value(ceo, "revenue_total")).toBeCloseTo(22.57, 2);
    expect(await value(ceo, "survey_answers")).toBe(30);
    expect(await value(ceo, "users_total", { kind: "CAMPAIGN", segment: "UNILU" })).toBe(3);
    expect(await value(ceo, "paying_users", { kind: "CAMPAIGN", segment: "UNILU" })).toBe(1);

    const goals = await listGoals(db, ceo, ORG, { activeOnly: true });
    expect(goals.find((g) => g.scope === "COMPANY" && g.metricKey === "paying_users")).toMatchObject({ measured: true, value: 2 });
    expect(goals.find((g) => g.segment === "UNILU")).toMatchObject({ measured: true, value: 1 });

    const dashboard = await getCeoDashboard(db, ceo, ORG, NOW);
    expect(dashboard.headline.find((h) => h.key === "revenue_total")!.total).toBeCloseTo(22.57, 2);
  });

  it("ne double rien quand on relève plusieurs fois, même en même temps", async () => {
    const before = await db.kpiValue.count();
    expect(await syncAcadiaKpis(db, facts(), ORG.today)).toEqual({ written: 0, removed: 0 });
    await Promise.all([syncAcadiaKpis(db, facts(), ORG.today), syncAcadiaKpis(db, facts(), ORG.today)]);
    expect(await db.kpiValue.count()).toBe(before);
  });

  it("retire un paiement annulé du jour où il avait été compté", async () => {
    const all = facts().payments;
    await syncAcadiaKpis(db, facts({ payments: all.slice(1) }), ORG.today);
    expect(await value(ceo, "revenue_total")).toBeCloseTo(18.78, 2);
    expect(await value(ceo, "paying_users")).toBe(2);
    expect(await db.kpiValue.count({ where: { bucketKey: { startsWith: "acadia|revenue_total|2026-10-06" } } })).toBe(0);
    await syncAcadiaKpis(db, facts(), ORG.today);
    expect(await value(ceo, "revenue_total")).toBeCloseTo(22.57, 2);
  });

  it("refuse la saisie manuelle et les compteurs de tâches sur un KPI relevé", async () => {
    await expect(recordKpiValue(db, ceo, { kpiKey: "revenue_total", date: ORG.today, value: 500 })).rejects.toMatchObject({ code: "VALIDATION" });
    await applyTaskMetricDelta(db, { kpiKey: "paying_users", today: ORG.today, memberId: creator.id, teamId: null, role: "BRAND_CREATOR", delta: 5 });
    expect(await value(ceo, "paying_users")).toBe(2);
    await expect(recordKpiValue(db, creator, { kpiKey: "views", date: ORG.today, value: 10 })).resolves.toBeTruthy();
  });

  it("garde une définition modifiée par le CEO", async () => {
    await db.kpi.update({ where: { key: "surveys_published" }, data: { name: "Enquêtes en ligne" } });
    await syncAcadiaKpis(db, facts(), ORG.today);
    expect((await db.kpi.findUnique({ where: { key: "surveys_published" } }))?.name).toBe("Enquêtes en ligne");
  });
});

describe("les recettes réelles restent au CEO", () => {
  it("KPI, objectifs et revue mensuelle", async () => {
    for (const actor of [creator, hr]) {
      expect(await value(actor, "revenue_total")).toBeUndefined();
      expect(await value(actor, "average_revenue_per_payer")).toBeUndefined();
      expect(await value(actor, "paying_users")).toBe(2);
      const goals = await listGoals(db, actor, ORG, { activeOnly: true });
      expect(goals.some((g) => g.metricKey === "revenue_total")).toBe(false);
      expect(goals.some((g) => g.metricKey === "paying_users")).toBe(true);
    }
    const revenueGoal = await db.goal.findFirstOrThrow({ where: { metricKey: "revenue_total" } });
    await expect(getGoal(db, creator, revenueGoal.id, ORG)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getGoal(db, ceo, revenueGoal.id, ORG)).resolves.toBeTruthy();

    await submitMonthlyReview(db, ceo, { monthKey: "2026-10", scope: { kind: "company" }, whatWorked: "Lancement", whatFailed: "Rien", learned: "Écouter", changesNext: "Continuer" }, ORG);
    const keys = async (actor: Actor) => {
      const [review] = await listMonthlyReviews(db, actor, "2026-10");
      return (review?.metrics as { kpis: { key: string }[] } | undefined)?.kpis.map((kpi) => kpi.key) ?? [];
    };
    expect(await keys(ceo)).toContain("revenue_total");
    const seen = await keys(hr);
    expect(seen).toContain("paying_users");
    expect(seen).not.toContain("revenue_total");
  });
});
