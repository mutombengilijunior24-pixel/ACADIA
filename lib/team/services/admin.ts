import type { Prisma } from "@/lib/generated/team/client";
import { AuditAction, record } from "@/lib/team/audit";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid, notFound } from "@/lib/team/errors";
import { canConfigure, type Actor } from "@/lib/team/rbac";
import {
  orgSettingsSchema,
  taskTemplateSchema,
  updateTaskTemplateSchema,
  type OrgSettingsInput,
  type TaskTemplateInput,
} from "@/lib/team/validation";

export async function listTaskTemplates(db: DbClient) {
  return db.taskTemplate.findMany({ orderBy: [{ role: "asc" }, { frequency: "asc" }, { sortOrder: "asc" }] });
}

async function assertMetric(db: DbClient, metricKey: string | null | undefined) {
  if (!metricKey) return;
  const kpi = await db.kpi.findUnique({ where: { key: metricKey }, select: { key: true } });
  if (!kpi) throw invalid("KPI inconnu.");
}

export async function createTaskTemplate(db: Db, actor: Actor, rawInput: TaskTemplateInput) {
  if (!canConfigure(actor)) throw forbidden();
  const input = taskTemplateSchema.parse(rawInput);
  await assertMetric(db, input.metricKey);
  return db.$transaction(async (tx) => {
    const template = await tx.taskTemplate.create({ data: { ...input, metricKey: input.metricKey ?? null } });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.CONFIG_UPDATED,
      entityType: "TaskTemplate",
      entityId: template.id,
      metadata: { created: true, ...input } as Prisma.InputJsonValue,
    });
    return template;
  });
}

/**
 * Modifier un template n'affecte que les périodes futures :
 * les tâches déjà générées conservent leur cible (historique fidèle).
 */
export async function updateTaskTemplate(db: Db, actor: Actor, templateId: string, rawInput: Partial<TaskTemplateInput>) {
  if (!canConfigure(actor)) throw forbidden();
  const input = updateTaskTemplateSchema.parse(rawInput);
  if (Object.keys(input).length === 0) throw invalid("Aucune modification.");
  const existing = await db.taskTemplate.findUnique({ where: { id: templateId }, select: { id: true } });
  if (!existing) throw notFound("Template introuvable.");
  await assertMetric(db, input.metricKey);
  return db.$transaction(async (tx) => {
    const template = await tx.taskTemplate.update({ where: { id: templateId }, data: input });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.CONFIG_UPDATED,
      entityType: "TaskTemplate",
      entityId: templateId,
      metadata: input as Prisma.InputJsonValue,
    });
    return template;
  });
}

export async function updateOrgSettings(db: Db, actor: Actor, rawInput: OrgSettingsInput) {
  if (!canConfigure(actor)) throw forbidden();
  const input = orgSettingsSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    const settings = await tx.orgSettings.upsert({ where: { id: "acadia" }, create: { id: "acadia", ...input }, update: input });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.CONFIG_UPDATED,
      entityType: "OrgSettings",
      entityId: "acadia",
      metadata: input,
    });
    return settings;
  });
}
