/**
 * Configuration de départ du Team OS — aucune commande à lancer.
 *
 * - À la création du premier CEO : réglages d'organisation, définitions KPI, templates de
 *   tâches par rôle. Idempotent : ne recrée pas un template existant (même rôle + titre +
 *   fréquence) et n'écrase jamais une configuration modifiée depuis l'administration.
 * - Sur demande du CEO (/team/admin) : objectifs d'entreprise 2026–2027 et cibles par université.
 *
 * Aucun utilisateur, aucune valeur KPI, aucun résultat n'est créé.
 */
import type { DbClient } from "@/lib/team/db";
import { COMPANY_GOALS_2026_2027, DEFAULT_KPIS, DEFAULT_TEMPLATES, UNIVERSITY_TARGETS } from "@/lib/team/defaults";
import { dayKeyToDate } from "@/lib/team/dates";

export async function seedConfiguration(db: DbClient) {
  await db.orgSettings.upsert({ where: { id: "acadia" }, create: { id: "acadia" }, update: {} });

  for (const [index, kpi] of DEFAULT_KPIS.entries()) {
    await db.kpi.upsert({
      where: { key: kpi.key },
      create: {
        key: kpi.key,
        name: kpi.name,
        category: kpi.category,
        unit: kpi.unit ?? null,
        aggregation: kpi.aggregation ?? "SUM",
        lowerIsBetter: kpi.lowerIsBetter ?? false,
        sortOrder: index,
      },
      update: {},
    });
  }

  let created = 0;
  for (const [index, template] of DEFAULT_TEMPLATES.entries()) {
    const existing = await db.taskTemplate.findFirst({
      where: { role: template.role, title: template.title, frequency: template.frequency },
      select: { id: true },
    });
    if (existing) continue;
    await db.taskTemplate.create({
      data: {
        role: template.role,
        title: template.title,
        frequency: template.frequency,
        target: template.target ?? 1,
        metricKey: template.metricKey ?? null,
        priority: template.priority ?? "P3_NORMAL",
        required: template.required ?? true,
        evidenceRequired: template.evidenceRequired ?? false,
        description: template.description ?? null,
        expectedOutput: template.expectedOutput ?? null,
        expectedOutcome: template.expectedOutcome ?? null,
        sortOrder: index,
      },
    });
    created += 1;
  }
  return { kpis: DEFAULT_KPIS.length, templatesCreated: created };
}

export async function seedCompanyGoals(db: DbClient) {
  let created = 0;
  for (const goal of COMPANY_GOALS_2026_2027) {
    const exists = await db.goal.findFirst({ where: { scope: "COMPANY", title: goal.title }, select: { id: true } });
    if (exists) continue;
    await db.goal.create({
      data: {
        title: goal.title,
        scope: "COMPANY",
        period: "YEAR",
        startDate: dayKeyToDate(goal.start),
        endDate: dayKeyToDate(goal.end),
        metricKey: goal.metricKey,
        target: goal.target,
        unit: "unit" in goal ? goal.unit : null,
        direction: "direction" in goal ? goal.direction : "AT_LEAST",
      },
    });
    created += 1;
  }
  for (const university of UNIVERSITY_TARGETS) {
    const title = `${university.segment} — ${university.paying} payants`;
    const exists = await db.goal.findFirst({ where: { scope: "CAMPAIGN", segment: university.segment }, select: { id: true } });
    if (exists) continue;
    await db.goal.create({
      data: {
        title,
        description: `Population cible : ${university.population} étudiants.`,
        scope: "CAMPAIGN",
        period: "YEAR",
        segment: university.segment,
        startDate: dayKeyToDate("2026-10-01"),
        endDate: dayKeyToDate("2027-09-30"),
        metricKey: "paying_users",
        target: university.paying,
      },
    });
    created += 1;
  }
  return { goalsCreated: created };
}
