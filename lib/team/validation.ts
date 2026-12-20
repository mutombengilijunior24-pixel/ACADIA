import { z } from "zod";

import {
  BlockerPriority,
  BlockerStatus,
  EvidenceType,
  GoalDirection,
  GoalPeriod,
  GoalScope,
  GoalStatus,
  KpiAggregation,
  KpiCategory,
  KpiScope,
  MissionStatus,
  Recurrence,
  TaskPriority,
  TeamRole,
} from "@/lib/generated/team/enums";
import { isDayKey, isValidTimezone } from "@/lib/team/dates";

/**
 * Schémas de validation serveur du Team OS.
 * Toute entrée provenant du client est validée ici avant d'atteindre la base.
 */

const id = z.string().trim().min(1).max(64);
const title = z.string().trim().min(1, "Titre requis.").max(200);
const longText = z.string().trim().max(5000);
const shortText = z.string().trim().max(1000);

const optionalText = (schema: z.ZodString) =>
  schema
    .nullish()
    .transform((value) => (value === undefined ? undefined : value === null || value === "" ? null : value));

export const dayKeySchema = z.string().refine(isDayKey, "Date invalide (AAAA-MM-JJ).");
export const weekKeySchema = z.string().regex(/^\d{4}-W\d{2}$/, "Semaine invalide (AAAA-Wss).");
export const monthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mois invalide (AAAA-MM).");

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }, "Lien invalide (http/https).");

const nonNegative = z.number().finite().min(0, "La valeur ne peut pas être négative.");

// ------------------------------------------------------------
// Tâches
// ------------------------------------------------------------

export const createTaskSchema = z.object({
  title,
  description: optionalText(longText),
  assigneeId: id.optional(),
  teamId: id.nullish(),
  priority: z.enum(TaskPriority).default("P3_NORMAL"),
  dueDate: dayKeySchema.nullish(),
  goalId: id.nullish(),
  missionId: id.nullish(),
  essentialOp: z.boolean().default(false),
  target: z.number().int().min(1).max(10_000).default(1),
  metricKey: z.string().trim().max(64).nullish(),
  expectedOutput: optionalText(shortText),
  expectedOutcome: optionalText(shortText),
  evidenceRequired: z.boolean().default(false),
  required: z.boolean().default(true),
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;

export const taskActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("increment"), delta: z.number().int().min(-1000).max(1000).refine((v) => v !== 0) }),
  z.object({ action: z.literal("setProgress"), value: z.number().int().min(0).max(100_000) }),
  z.object({
    action: z.literal("complete"),
    actualOutput: optionalText(shortText),
    outputAchieved: z.boolean().nullish(),
    actualOutcome: optionalText(shortText),
    outcomeAchieved: z.boolean().nullish(),
  }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("cancel") }),
  z.object({
    action: z.literal("result"),
    actualOutput: optionalText(shortText),
    outputAchieved: z.boolean().nullish(),
    actualOutcome: optionalText(shortText),
    outcomeAchieved: z.boolean().nullish(),
  }),
]);
export type TaskActionInput = z.input<typeof taskActionSchema>;

export const addEvidenceSchema = z
  .object({
    type: z.enum(EvidenceType),
    url: httpUrl.nullish(),
    note: optionalText(shortText),
  })
  .superRefine((value, ctx) => {
    const needsUrl = value.type === "LINK" || value.type === "FILE" || value.type === "IMAGE";
    if (needsUrl && !value.url) {
      ctx.addIssue({ code: "custom", path: ["url"], message: "Un lien est requis pour ce type de preuve." });
    }
    if (value.type === "NOTE" && !value.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Une note est requise." });
    }
    if (!value.url && !value.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Ajoutez un lien ou une note." });
    }
  });
export type AddEvidenceInput = z.input<typeof addEvidenceSchema>;

// ------------------------------------------------------------
// Blocages
// ------------------------------------------------------------

export const createBlockerSchema = z.object({
  title,
  description: optionalText(longText),
  priority: z.enum(BlockerPriority).default("NORMAL"),
  responsibleId: id.nullish(),
  deadline: dayKeySchema.nullish(),
  missionId: id.nullish(),
  taskId: id.nullish(),
});
export type CreateBlockerInput = z.input<typeof createBlockerSchema>;

export const blockerActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resolve"), resolution: z.string().trim().min(1, "Résolution requise.").max(2000) }),
  z.object({ action: z.literal("assign"), responsibleId: id }),
  z.object({ action: z.literal("reopen") }),
]);
export type BlockerActionInput = z.input<typeof blockerActionSchema>;

export const blockerFilterSchema = z.object({
  status: z.enum(BlockerStatus).optional(),
  priority: z.enum(BlockerPriority).optional(),
});

// ------------------------------------------------------------
// Objectifs
// ------------------------------------------------------------

const goalBase = z.object({
  title,
  description: optionalText(longText),
  scope: z.enum(GoalScope),
  period: z.enum(GoalPeriod),
  startDate: dayKeySchema,
  endDate: dayKeySchema,
  metricKey: z.string().trim().max(64).nullish(),
  target: nonNegative,
  current: nonNegative.optional(),
  unit: z.string().trim().max(16).nullish(),
  direction: z.enum(GoalDirection).default("AT_LEAST"),
  segment: z.string().trim().max(64).nullish(),
  role: z.enum(TeamRole).nullish(),
  parentId: id.nullish(),
  teamId: id.nullish(),
  ownerId: id.nullish(),
});

export const createGoalSchema = goalBase.superRefine((value, ctx) => {
  if (value.endDate < value.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "La fin doit suivre le début." });
  }
  if (value.scope === "TEAM" && !value.teamId) {
    ctx.addIssue({ code: "custom", path: ["teamId"], message: "Équipe requise." });
  }
  if (value.scope === "ROLE" && !value.role) {
    ctx.addIssue({ code: "custom", path: ["role"], message: "Rôle requis." });
  }
  if (value.scope === "CAMPAIGN" && !value.segment) {
    ctx.addIssue({ code: "custom", path: ["segment"], message: "Segment de campagne requis (ex. UNILU)." });
  }
});
export type CreateGoalInput = z.input<typeof createGoalSchema>;

export const updateGoalSchema = z
  .object({
    title: title.optional(),
    description: optionalText(longText),
    target: nonNegative.optional(),
    current: nonNegative.optional(),
    status: z.enum(GoalStatus).optional(),
    startDate: dayKeySchema.optional(),
    endDate: dayKeySchema.optional(),
    metricKey: z.string().trim().max(64).nullish(),
    segment: z.string().trim().max(64).nullish(),
  })
  .refine((value) => Object.keys(value).length > 0, "Aucune modification.");
export type UpdateGoalInput = z.input<typeof updateGoalSchema>;

// ------------------------------------------------------------
// Missions
// ------------------------------------------------------------

export const createMissionSchema = z.object({
  title,
  objective: z.string().trim().min(1, "Objectif requis.").max(1000),
  description: optionalText(longText),
  ownerId: id.optional(),
  goalId: id.nullish(),
  startDate: dayKeySchema.nullish(),
  deadline: dayKeySchema.nullish(),
  metricKey: z.string().trim().max(64).nullish(),
  targetValue: nonNegative.nullish(),
  status: z.enum(MissionStatus).default("PLANNED"),
  members: z
    .array(z.object({ memberId: id, contribution: optionalText(shortText) }))
    .max(50)
    .default([]),
  milestones: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
});
export type CreateMissionInput = z.input<typeof createMissionSchema>;

export const missionActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update"),
    title: title.optional(),
    objective: z.string().trim().min(1).max(1000).optional(),
    description: optionalText(longText),
    status: z.enum(MissionStatus).optional(),
    currentValue: nonNegative.optional(),
    targetValue: nonNegative.nullish(),
    deadline: dayKeySchema.nullish(),
    result: optionalText(longText),
  }),
  z.object({ action: z.literal("addMember"), memberId: id, contribution: optionalText(shortText) }),
  z.object({ action: z.literal("removeMember"), memberId: id }),
  z.object({ action: z.literal("addMilestone"), title, dueDate: dayKeySchema.nullish() }),
  z.object({ action: z.literal("toggleMilestone"), milestoneId: id, done: z.boolean() }),
]);
export type MissionActionInput = z.input<typeof missionActionSchema>;

export const missionFilterSchema = z
  .enum(["all", "mine", "ACTIVE", "AT_RISK", "BLOCKED", "COMPLETED"])
  .catch("all");
export type MissionFilter = z.infer<typeof missionFilterSchema>;

// ------------------------------------------------------------
// KPI
// ------------------------------------------------------------

export const recordKpiSchema = z.object({
  kpiKey: z.string().trim().min(1).max(64),
  date: dayKeySchema,
  value: z.number().finite().min(0, "La valeur ne peut pas être négative.").max(1e12),
  scope: z.enum(KpiScope).default("COMPANY"),
  teamId: id.nullish(),
  memberId: id.nullish(),
  segment: z.string().trim().max(64).nullish(),
  note: optionalText(shortText),
});
export type RecordKpiInput = z.input<typeof recordKpiSchema>;

export const kpiDefinitionSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,63}$/, "Clé : minuscules, chiffres et _ uniquement."),
  name: z.string().trim().min(1).max(120),
  category: z.enum(KpiCategory),
  unit: z.string().trim().max(16).nullish(),
  aggregation: z.enum(KpiAggregation).default("SUM"),
  lowerIsBetter: z.boolean().default(false),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type KpiDefinitionInput = z.input<typeof kpiDefinitionSchema>;

// ------------------------------------------------------------
// Rapports
// ------------------------------------------------------------

const count = z.number().int().min(0).max(100_000).default(0);

export const dailyReportSchema = z.object({
  date: dayKeySchema.optional(),
  yesterdayResult: optionalText(shortText),
  todayPriority: optionalText(shortText),
  activities: z
    .object({
      newContacts: count,
      followups: count,
      calls: count,
      visits: count,
      contents: count,
      tests: count,
      other: optionalText(z.string().trim().max(300)),
    })
    .default({ newContacts: 0, followups: 0, calls: 0, visits: 0, contents: 0, tests: 0, other: null }),
  results: z
    .object({
      leads: count,
      meetings: count,
      payments: count,
      outputs: count,
      bugsResolved: count,
      partnerships: count,
      other: optionalText(z.string().trim().max(300)),
    })
    .default({ leads: 0, meetings: 0, payments: 0, outputs: 0, bugsResolved: 0, partnerships: 0, other: null }),
  blocker: optionalText(shortText),
  tomorrowPriority: optionalText(shortText),
});
export type DailyReportInput = z.input<typeof dailyReportSchema>;

const reviewScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("member") }),
  z.object({ kind: z.literal("team"), teamId: id }),
  z.object({ kind: z.literal("company") }),
]);

export const weeklyReviewSchema = z.object({
  scope: reviewScopeSchema.default({ kind: "member" }),
  weekKey: weekKeySchema,
  lines: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        target: z.number().finite().min(0),
        actual: z.number().finite().min(0),
        comment: optionalText(z.string().trim().max(500)),
        nextAction: optionalText(z.string().trim().max(500)),
      }),
    )
    .max(50)
    .default([]),
  wins: optionalText(longText),
  blockers: optionalText(longText),
  learning: optionalText(longText),
  nextWeek: optionalText(longText),
});
export type WeeklyReviewInput = z.input<typeof weeklyReviewSchema>;

const requiredLong = z.string().trim().min(1, "Champ obligatoire.").max(5000);

export const monthlyReviewSchema = z.object({
  scope: reviewScopeSchema.default({ kind: "company" }),
  monthKey: monthKeySchema,
  whatWorked: requiredLong,
  whatFailed: requiredLong,
  learned: requiredLong,
  changesNext: requiredLong,
});
export type MonthlyReviewInput = z.input<typeof monthlyReviewSchema>;

// ------------------------------------------------------------
// Administration
// ------------------------------------------------------------

export const taskTemplateSchema = z.object({
  role: z.enum(TeamRole),
  title,
  description: optionalText(longText),
  frequency: z.enum(Recurrence).refine((value) => value !== "ONCE", "Fréquence récurrente requise."),
  target: z.number().int().min(1).max(10_000).default(1),
  metricKey: z.string().trim().max(64).nullish(),
  priority: z.enum(TaskPriority).default("P3_NORMAL"),
  required: z.boolean().default(true),
  evidenceRequired: z.boolean().default(false),
  expectedOutput: optionalText(shortText),
  expectedOutcome: optionalText(shortText),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type TaskTemplateInput = z.input<typeof taskTemplateSchema>;

export const updateTaskTemplateSchema = taskTemplateSchema.partial();

export const createMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email invalide.").max(254),
  name: z.string().trim().min(1).max(120),
  role: z.enum(TeamRole).default("MEMBER"),
  teamIds: z.array(id).max(20).default([]),
});
export type CreateMemberInput = z.input<typeof createMemberSchema>;

export const updateMemberSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(TeamRole).optional(),
  active: z.boolean().optional(),
});
export type UpdateMemberInput = z.input<typeof updateMemberSchema>;

export const createTeamSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: optionalText(shortText),
});
export type CreateTeamInput = z.input<typeof createTeamSchema>;

export const membershipSchema = z.object({
  teamId: id,
  memberId: id,
  isLead: z.boolean().default(false),
  remove: z.boolean().default(false),
});
export type MembershipInput = z.input<typeof membershipSchema>;

export const orgSettingsSchema = z.object({
  timezone: z.string().trim().refine(isValidTimezone, "Fuseau horaire inconnu.").optional(),
  weeklyReviewDay: z.number().int().min(1).max(7).optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
});
export type OrgSettingsInput = z.input<typeof orgSettingsSchema>;

