import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/team/rbac";
import { updateTaskTemplate } from "@/lib/team/services/admin";
import { applyBlockerAction, createBlocker, listBlockers } from "@/lib/team/services/blockers";
import { getCeoDashboard } from "@/lib/team/services/dashboard";
import { createGoal, getGoal, listGoals, updateGoal } from "@/lib/team/services/goals";
import { kpiSummary, recordKpiValue } from "@/lib/team/services/kpis";
import { createMember, getMemberProfile, listTeamOverview, updateMember } from "@/lib/team/services/members";
import { applyMissionAction, createMission, getMission, listMissions } from "@/lib/team/services/missions";
import { listDailyReports, submitDailyReport } from "@/lib/team/services/reports";
import {
  addEvidence,
  applyTaskAction,
  createTask,
  getTask,
  listTasksOfMember,
  validateEvidence,
} from "@/lib/team/services/tasks";

import { NOW, ORG, createTestDb, makeMember, makeTeam, type TestDb, destroyTestDb } from "./helpers";

let db: TestDb;
let ceo: Actor;
let hr: Actor;
let cto: Actor;
let salesLead: Actor;
let memberA: Actor; // équipe Sales
let memberB: Actor; // équipe Brand
let salesId: string;
let brandId: string;

beforeAll(async () => {
  db = await createTestDb();
  salesId = (await makeTeam(db, "Sales")).id;
  brandId = (await makeTeam(db, "Brand")).id;
  ceo = await makeMember(db, "CEO");
  hr = await makeMember(db, "HR");
  cto = await makeMember(db, "CTO");
  salesLead = await makeMember(db, "MANAGER", { leads: [salesId] });
  memberA = await makeMember(db, "BUSINESS_DEVELOPMENT", { teams: [salesId] });
  memberB = await makeMember(db, "BRAND_CREATOR", { teams: [brandId] });
});

afterAll(async () => {
  await destroyTestDb(db);
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "OK",
    (error: { code?: string; name?: string }) => (error.name === "ZodError" ? "ZodError" : (error.code ?? String(error))),
  );

describe("isolation des données entre membres", () => {
  it("Member A ne voit ni ne modifie les tâches de Member B (y compris par ID dans l'URL)", async () => {
    const { task } = await createTask(db, memberB, { title: "Tâche privée de B", essentialOp: true }, ORG);
    expect(await code(getTask(db, memberA, task.id))).toBe("NOT_FOUND");
    expect(await code(applyTaskAction(db, memberA, task.id, { action: "complete" }, ORG))).toBe("NOT_FOUND");
    expect(await code(addEvidence(db, memberA, task.id, { type: "NOTE", note: "x" }))).toBe("NOT_FOUND");
    expect(await code(listTasksOfMember(db, memberA, memberB.id, { from: new Date(0), to: new Date(8.64e15) }))).toBe("NOT_FOUND");
  });

  it("Member A ne peut pas assigner une tâche à B", async () => {
    expect(await code(createTask(db, memberA, { title: "Pour B", assigneeId: memberB.id }, ORG))).toBe("FORBIDDEN");
  });

  it("les rapports quotidiens ne sont visibles que par l'auteur, ses managers, HR et le CEO", async () => {
    await submitDailyReport(db, memberB, { todayPriority: "Tournage" }, ORG);
    const seenByA = await listDailyReports(db, memberA, ORG.today);
    expect(seenByA.submitted.map((report) => report.memberId)).not.toContain(memberB.id);
    const seenByHr = await listDailyReports(db, hr, ORG.today);
    expect(seenByHr.submitted.map((report) => report.memberId)).toContain(memberB.id);
    const seenByLead = await listDailyReports(db, salesLead, ORG.today);
    expect(seenByLead.submitted.map((report) => report.memberId)).not.toContain(memberB.id);
  });
});

describe("périmètre du manager", () => {
  it("ne voit que ses équipes", async () => {
    const overview = await listTeamOverview(db, salesLead, ORG, NOW);
    const ids = overview.rows.map((row) => row.id);
    expect(ids).toContain(memberA.id);
    expect(ids).not.toContain(memberB.id);
    expect(await code(getMemberProfile(db, salesLead, memberB.id, ORG, NOW))).toBe("NOT_FOUND");
  });

  it("assigne aux membres de son équipe seulement", async () => {
    expect(await code(createTask(db, salesLead, { title: "Appeler UNILU", assigneeId: memberA.id, essentialOp: true }, ORG))).toBe("OK");
    expect(await code(createTask(db, salesLead, { title: "Vidéo", assigneeId: memberB.id }, ORG))).toBe("FORBIDDEN");
  });

  it("ne voit pas les blocages des autres équipes", async () => {
    const blocker = await createBlocker(db, memberB, { title: "Blocage Brand" }, ORG);
    const visible = await listBlockers(db, salesLead);
    expect(visible.map((entry) => entry.id)).not.toContain(blocker.id);
    expect(await code(applyBlockerAction(db, salesLead, blocker.id, { action: "resolve", resolution: "x" }))).toBe("NOT_FOUND");
    expect(await code(applyBlockerAction(db, memberA, blocker.id, { action: "assign", responsibleId: memberA.id }))).toBe("NOT_FOUND");
    expect((await listBlockers(db, ceo)).map((entry) => entry.id)).toContain(blocker.id);
  });
});

describe("HR n'obtient pas les droits CEO", () => {
  it("ne peut ni voir le dashboard CEO, ni configurer, ni créer d'objectif d'entreprise", async () => {
    expect(await code(getCeoDashboard(db, hr, ORG, NOW))).toBe("FORBIDDEN");
    const template = await db.taskTemplate.findFirstOrThrow();
    expect(await code(updateTaskTemplate(db, hr, template.id, { target: 99 }))).toBe("FORBIDDEN");
    expect(
      await code(
        createGoal(db, hr, {
          title: "Objectif HR",
          scope: "COMPANY",
          period: "YEAR",
          startDate: "2026-10-01",
          endDate: "2027-09-30",
          target: 1,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("gère les personnes mais ne crée pas de CEO et ne modifie pas un CEO", async () => {
    expect(await code(createMember(db, hr, { email: "new.hire@acadia.test", name: "Nouvelle recrue", role: "MEMBER" }))).toBe("OK");
    expect(await code(createMember(db, hr, { email: "fake.ceo@acadia.test", name: "X", role: "CEO" }))).toBe("FORBIDDEN");
    expect(await code(updateMember(db, hr, ceo.id, { active: false }))).toBe("FORBIDDEN");
    expect(await code(updateMember(db, hr, memberA.id, { role: "CEO" }))).toBe("FORBIDDEN");
    expect(await code(updateMember(db, memberA, memberB.id, { name: "Pirate" }))).toBe("FORBIDDEN");
  });

  it("ne pilote pas le travail opérationnel", async () => {
    expect(await code(createTask(db, hr, { title: "Pour A", assigneeId: memberA.id }, ORG))).toBe("FORBIDDEN");
  });
});

describe("objectifs", () => {
  it("un membre ne peut pas modifier un objectif global", async () => {
    const goal = await createGoal(db, ceo, {
      title: "1 000 payants",
      scope: "COMPANY",
      period: "YEAR",
      startDate: "2026-10-01",
      endDate: "2027-09-30",
      target: 1000,
      metricKey: "paying_users",
    });
    expect(await code(updateGoal(db, memberA, goal.id, { target: 1 }))).toBe("FORBIDDEN");
    expect(await code(updateGoal(db, salesLead, goal.id, { status: "COMPLETED" }))).toBe("FORBIDDEN");
    expect(await code(updateGoal(db, ceo, goal.id, { target: 1200 }))).toBe("OK");
  });

  it("un objectif individuel reste privé", async () => {
    const goal = await createGoal(db, memberB, {
      title: "Objectif perso B",
      scope: "INDIVIDUAL",
      period: "MONTH",
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      target: 20,
    });
    expect(await code(getGoal(db, memberA, goal.id, ORG))).toBe("NOT_FOUND");
    const listed = await listGoals(db, memberA, ORG);
    expect(listed.map((entry) => entry.id)).not.toContain(goal.id);
    expect(await code(createGoal(db, memberA, { title: "Pour B", scope: "INDIVIDUAL", ownerId: memberB.id, period: "WEEK", startDate: "2026-10-05", endDate: "2026-10-11", target: 1 }))).toBe("FORBIDDEN");
  });

  it("rejette les valeurs incohérentes", async () => {
    expect(
      await code(
        createGoal(db, ceo, { title: "x", scope: "COMPANY", period: "YEAR", startDate: "2027-01-01", endDate: "2026-01-01", target: 1 }),
      ),
    ).toBe("ZodError");
  });
});

describe("missions", () => {
  it("impossible d'accéder à une mission en changeant l'ID", async () => {
    const mission = await createMission(db, ceo, {
      title: "Mission Brand",
      objective: "Test",
      ownerId: memberB.id,
    });
    expect(await code(getMission(db, memberA, mission.id, ORG))).toBe("NOT_FOUND");
    expect(await code(applyMissionAction(db, memberA, mission.id, { action: "update", status: "COMPLETED" }))).toBe("NOT_FOUND");
    expect((await listMissions(db, memberA, "all", ORG)).map((entry) => entry.id)).not.toContain(mission.id);
    // Le CTO a la visibilité produit/tech sur toutes les missions, sans droit d'édition.
    expect(await code(getMission(db, cto, mission.id, ORG))).toBe("OK");
    expect(await code(applyMissionAction(db, cto, mission.id, { action: "update", status: "COMPLETED" }))).toBe("FORBIDDEN");
  });

  it("un membre ne peut pas créer de mission ; un manager n'implique que ses équipes", async () => {
    expect(await code(createMission(db, memberA, { title: "x", objective: "y" }))).toBe("FORBIDDEN");
    expect(await code(createMission(db, salesLead, { title: "x", objective: "y", members: [{ memberId: memberB.id }] }))).toBe("FORBIDDEN");
    expect(await code(createMission(db, salesLead, { title: "Sales push", objective: "y", members: [{ memberId: memberA.id }] }))).toBe("OK");
  });
});

describe("preuves", () => {
  it("un membre ne peut pas valider la preuve d'un autre, ni la sienne", async () => {
    const { task } = await createTask(db, salesLead, { title: "Rendez-vous UPL", assigneeId: memberA.id, essentialOp: true }, ORG);
    const evidence = await addEvidence(db, memberA, task.id, { type: "CRM_RECORD", note: "RDV doyen faculté" });
    expect(await code(validateEvidence(db, memberA, evidence.id))).toBe("FORBIDDEN");
    expect(await code(validateEvidence(db, memberB, evidence.id))).toBe("NOT_FOUND");
    expect(await code(validateEvidence(db, hr, evidence.id))).toBe("FORBIDDEN");
    expect(await code(validateEvidence(db, salesLead, evidence.id))).toBe("OK");
  });
});

describe("KPI", () => {
  it("la saisie suit la catégorie et refuse les valeurs négatives", async () => {
    expect(await code(recordKpiValue(db, memberB, { kpiKey: "revenue_total", date: ORG.today, value: 500 }))).toBe("FORBIDDEN");
    expect(await code(recordKpiValue(db, memberB, { kpiKey: "views", date: ORG.today, value: 12000 }))).toBe("OK");
    expect(await code(recordKpiValue(db, cto, { kpiKey: "uptime", date: ORG.today, value: -1 }))).toBe("ZodError");
    expect(await code(recordKpiValue(db, memberB, { kpiKey: "views", date: ORG.today, value: 1, scope: "INDIVIDUAL", memberId: memberA.id }))).toBe("FORBIDDEN");
  });

  it("arrondit les montants USD au centime", async () => {
    const value = await recordKpiValue(db, ceo, { kpiKey: "revenue_total", date: ORG.today, value: 19.999 });
    expect(value.value).toBe(20);
    const precise = await recordKpiValue(db, ceo, { kpiKey: "revenue_total", date: ORG.today, value: 12.345 });
    expect(precise.value).toBe(12.35);
  });

  it("les KPI individuels d'un autre membre ne sont pas lisibles", async () => {
    const range = { start: ORG.today, end: ORG.today };
    expect(await code(kpiSummary(db, memberA, { range, dimension: { kind: "INDIVIDUAL", memberId: memberB.id } }))).toBe("NOT_FOUND");
    expect(await code(kpiSummary(db, memberA, { range, dimension: { kind: "TEAM", teamId: brandId } }))).toBe("NOT_FOUND");
    expect(await code(kpiSummary(db, memberA, { range, dimension: { kind: "COMPANY" } }))).toBe("OK");
  });
});
