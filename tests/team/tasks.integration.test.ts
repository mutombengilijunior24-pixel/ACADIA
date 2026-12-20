import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyBlockerAction, createBlocker } from "@/lib/team/services/blockers";
import { companyTotals, measureMany } from "@/lib/team/services/kpis";
import {
  addEvidence,
  applyTaskAction,
  createTask,
  generateTasksForEveryone,
  generateTasksForMember,
  listTodayTasks,
} from "@/lib/team/services/tasks";

import { ORG, createTestDb, makeMember, makeTeam, orgOn, type TestDb, destroyTestDb } from "./helpers";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await destroyTestDb(db);
});

describe("génération des tâches quotidiennes", () => {
  it("génère les tâches du rôle depuis les templates", async () => {
    const team = await makeTeam(db);
    const bizdev = await makeMember(db, "BUSINESS_DEVELOPMENT", { teams: [team.id] });

    const { created } = await generateTasksForMember(db, bizdev.id, ORG);
    const templates = await db.taskTemplate.count({ where: { role: "BUSINESS_DEVELOPMENT", enabled: true } });
    expect(created).toBe(templates);

    const today = await listTodayTasks(db, bizdev.id, ORG);
    const prospects = today.find((task) => task.metricKey === "new_prospects");
    expect(prospects).toMatchObject({ kind: "COUNTER", target: 10, progress: 0, status: "TODO", teamId: team.id });
    // Pas 10 tâches identiques : un compteur unique.
    expect(today.filter((task) => task.title === "Nouveaux prospects qualifiés")).toHaveLength(1);
    expect(today.find((task) => task.title.startsWith("Proposition"))?.required).toBe(false);
  });

  it("est idempotente : 3 appels le même jour => une seule série", async () => {
    const brand = await makeMember(db, "BRAND_CREATOR");
    const first = await generateTasksForMember(db, brand.id, ORG);
    const second = await generateTasksForMember(db, brand.id, ORG);
    const third = await generateTasksForMember(db, brand.id, ORG);
    expect(first.created).toBeGreaterThan(0);
    expect(second.created).toBe(0);
    expect(third.created).toBe(0);
    expect(await db.task.count({ where: { assigneeId: brand.id } })).toBe(first.created);
  });

  it("est idempotente sous appels concurrents", async () => {
    const cto = await makeMember(db, "CTO");
    await Promise.all([1, 2, 3].map(() => generateTasksForMember(db, cto.id, ORG)));
    const templates = await db.taskTemplate.count({ where: { role: "CTO", enabled: true } });
    expect(await db.task.count({ where: { assigneeId: cto.id } })).toBe(templates);
  });

  it("ne régénère les hebdomadaires que la semaine suivante", async () => {
    const hr = await makeMember(db, "HR");
    await generateTasksForMember(db, hr.id, orgOn("2026-10-07"));
    const thursday = await generateTasksForMember(db, hr.id, orgOn("2026-10-08"));
    const dailyCount = await db.taskTemplate.count({ where: { role: "HR", frequency: "DAILY" } });
    const weeklyCount = await db.taskTemplate.count({ where: { role: "HR", frequency: "WEEKLY" } });
    expect(thursday.created).toBe(dailyCount);
    const nextMonday = await generateTasksForMember(db, hr.id, orgOn("2026-10-12"));
    expect(nextMonday.created).toBe(dailyCount + weeklyCount);
  });

  it("ignore les templates désactivés et les membres inactifs", async () => {
    const ceo = await makeMember(db, "CEO");
    const template = await db.taskTemplate.findFirstOrThrow({ where: { role: "CEO", title: "20 min de revue du dashboard" } });
    await db.taskTemplate.update({ where: { id: template.id }, data: { enabled: false } });
    await generateTasksForMember(db, ceo.id, ORG);
    expect(await db.task.count({ where: { assigneeId: ceo.id, templateId: template.id } })).toBe(0);
    await db.taskTemplate.update({ where: { id: template.id }, data: { enabled: true } });

    const inactive = await makeMember(db, "CTO");
    await db.member.update({ where: { id: inactive.id }, data: { active: false } });
    expect((await generateTasksForMember(db, inactive.id, ORG)).created).toBe(0);
  });

  it("génère pour toute l'équipe en une passe idempotente", async () => {
    const before = await generateTasksForEveryone(db, orgOn("2026-10-09"), null);
    const again = await generateTasksForEveryone(db, orgOn("2026-10-09"), null);
    expect(before.created).toBeGreaterThan(0);
    expect(again.created).toBe(0);
  });
});

describe("compteurs → KPI", () => {
  it("met à jour la progression, le statut et le KPI lié", async () => {
    const team = await makeTeam(db);
    const bizdev = await makeMember(db, "BUSINESS_DEVELOPMENT", { teams: [team.id] });
    await generateTasksForMember(db, bizdev.id, ORG);
    const calls = (await listTodayTasks(db, bizdev.id, ORG)).find((task) => task.metricKey === "calls")!;

    await applyTaskAction(db, bizdev, calls.id, { action: "increment", delta: 1 }, ORG);
    let updated = await applyTaskAction(db, bizdev, calls.id, { action: "increment", delta: 1 }, ORG);
    expect(updated).toMatchObject({ progress: 2, status: "IN_PROGRESS" });

    updated = await applyTaskAction(db, bizdev, calls.id, { action: "increment", delta: 1 }, ORG);
    expect(updated).toMatchObject({ progress: 3, status: "COMPLETED" });
    expect(updated.completedAt).not.toBeNull();
    expect(updated.completedById).toBe(bizdev.id);

    updated = await applyTaskAction(db, bizdev, calls.id, { action: "increment", delta: -1 }, ORG);
    expect(updated).toMatchObject({ progress: 2, status: "IN_PROGRESS", completedAt: null });

    const [individual, teamValue] = await measureMany(db, [
      { kpiKey: "calls", range: { start: ORG.today, end: ORG.today }, dimension: { kind: "INDIVIDUAL", memberId: bizdev.id } },
      { kpiKey: "calls", range: { start: ORG.today, end: ORG.today }, dimension: { kind: "TEAM", teamId: team.id } },
    ]);
    expect(individual).toBe(2);
    expect(teamValue).toBe(2);
    // Une seule ligne agrégée par membre/KPI/jour.
    expect(await db.kpiValue.count({ where: { memberId: bizdev.id, kpiKey: "calls" } })).toBe(1);
  });

  it("ne descend jamais sous zéro", async () => {
    const bizdev = await makeMember(db, "BUSINESS_DEVELOPMENT");
    await generateTasksForMember(db, bizdev.id, ORG);
    const meetings = (await listTodayTasks(db, bizdev.id, ORG)).find((task) => task.metricKey === "meetings")!;
    const updated = await applyTaskAction(db, bizdev, meetings.id, { action: "increment", delta: -5 }, ORG);
    expect(updated.progress).toBe(0);
    expect(await db.kpiValue.count({ where: { memberId: bizdev.id } })).toBe(0);
  });

  it("refuse l'incrément sur une tâche case à cocher", async () => {
    const cto = await makeMember(db, "CTO");
    await generateTasksForMember(db, cto.id, ORG);
    const monitoring = (await listTodayTasks(db, cto.id, ORG)).find((task) => task.title === "Monitoring système")!;
    await expect(applyTaskAction(db, cto, monitoring.id, { action: "increment", delta: 1 }, ORG)).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("agrège les totaux entreprise", async () => {
    const totals = await companyTotals(db, ["calls", "uptime", "unknown_kpi"], { start: ORG.today, end: ORG.today });
    expect(totals.get("calls")).toBeGreaterThanOrEqual(2);
    expect(totals.get("uptime")).toBeNull();
    expect(totals.get("unknown_kpi")).toBeNull();
  });
});

describe("complétion, résultats et preuves", () => {
  it("exige une preuve lorsque le template l'impose", async () => {
    const cto = await makeMember(db, "CTO");
    await generateTasksForMember(db, cto.id, ORG);
    const priority = (await listTodayTasks(db, cto.id, ORG)).find((task) => task.title === "Avancer une priorité produit")!;
    expect(priority.evidenceRequired).toBe(true);

    await expect(applyTaskAction(db, cto, priority.id, { action: "complete" }, ORG)).rejects.toMatchObject({
      code: "VALIDATION",
    });

    await expect(addEvidence(db, cto, priority.id, { type: "LINK", url: "javascript:alert(1)" })).rejects.toThrow();
    await addEvidence(db, cto, priority.id, { type: "LINK", url: "https://example.org/pr/42", note: "PR locale" });
    const done = await applyTaskAction(
      db,
      cto,
      priority.id,
      { action: "complete", actualOutput: "Export PDF livré", outputAchieved: true },
      ORG,
    );
    expect(done).toMatchObject({ status: "COMPLETED", actualOutput: "Export PDF livré", outputAchieved: true });

    const audit = await db.auditLog.findMany({ where: { entityId: priority.id } });
    expect(audit.map((entry) => entry.action)).toContain("TASK_COMPLETED");
    expect(await db.productEvent.count({ where: { name: "TEAM_TASK_COMPLETED" } })).toBeGreaterThan(0);
  });

  it("distingue activité, output et outcome", async () => {
    const bizdev = await makeMember(db, "BUSINESS_DEVELOPMENT");
    const { task, orphan } = await createTask(
      db,
      bizdev,
      {
        title: "Contacter 10 partenaires",
        expectedOutput: "Au moins 3 réponses",
        expectedOutcome: "2 rendez-vous",
        essentialOp: true,
      },
      ORG,
    );
    expect(orphan).toBe(false);
    const done = await applyTaskAction(
      db,
      bizdev,
      task.id,
      {
        action: "complete",
        actualOutput: "4 réponses",
        outputAchieved: true,
        actualOutcome: "1 rendez-vous",
        outcomeAchieved: false,
      },
      ORG,
    );
    expect(done).toMatchObject({
      expectedOutput: "Au moins 3 réponses",
      actualOutput: "4 réponses",
      expectedOutcome: "2 rendez-vous",
      actualOutcome: "1 rendez-vous",
      outputAchieved: true,
      outcomeAchieved: false,
    });
  });

  it("signale une tâche orpheline (ni objectif, ni mission, ni opération essentielle)", async () => {
    const member = await makeMember(db, "MEMBER");
    const { orphan } = await createTask(db, member, { title: "Ranger le drive" }, ORG);
    expect(orphan).toBe(true);
  });

  it("rouvre une tâche terminée", async () => {
    const member = await makeMember(db, "MEMBER");
    const { task } = await createTask(db, member, { title: "Tâche", essentialOp: true }, ORG);
    await applyTaskAction(db, member, task.id, { action: "complete" }, ORG);
    const reopened = await applyTaskAction(db, member, task.id, { action: "reopen" }, ORG);
    expect(reopened).toMatchObject({ status: "TODO", completedAt: null });
    expect(await db.auditLog.count({ where: { entityId: task.id, action: "TASK_REOPENED" } })).toBe(1);
  });
});

describe("blocages liés à une tâche", () => {
  it("bloque la tâche puis la libère à la résolution", async () => {
    const team = await makeTeam(db);
    const brand = await makeMember(db, "BRAND_CREATOR", { teams: [team.id] });
    const manager = await makeMember(db, "MANAGER", { leads: [team.id] });
    await generateTasksForMember(db, brand.id, ORG);
    const videos = (await listTodayTasks(db, brand.id, ORG)).find((task) => task.metricKey === "videos")!;
    await applyTaskAction(db, brand, videos.id, { action: "increment", delta: 1 }, ORG);

    const blocker = await createBlocker(
      db,
      brand,
      { title: "J'attends les logos de l'université", priority: "HIGH", taskId: videos.id, responsibleId: manager.id },
      ORG,
    );
    expect((await db.task.findUniqueOrThrow({ where: { id: videos.id } })).status).toBe("BLOCKED");
    expect(await db.notification.count({ where: { recipientId: manager.id, type: "BLOCKER_ASSIGNED" } })).toBe(1);

    // Un compteur bloqué reste bloqué même s'il progresse.
    const progressed = await applyTaskAction(db, brand, videos.id, { action: "increment", delta: 1 }, ORG);
    expect(progressed.status).toBe("BLOCKED");

    await applyBlockerAction(db, manager, blocker.id, { action: "resolve", resolution: "Logos reçus de l'UNILU" });
    const after = await db.task.findUniqueOrThrow({ where: { id: videos.id } });
    expect(after.status).toBe("IN_PROGRESS");
    const resolved = await db.blocker.findUniqueOrThrow({ where: { id: blocker.id } });
    expect(resolved).toMatchObject({ status: "RESOLVED", resolvedById: manager.id, resolution: "Logos reçus de l'UNILU" });
    expect(await db.productEvent.count({ where: { name: "TEAM_BLOCKER_RESOLVED" } })).toBeGreaterThan(0);
  });
});
