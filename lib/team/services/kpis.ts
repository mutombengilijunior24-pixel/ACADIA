import type { KpiCategory, TeamRole } from "@/lib/generated/team/enums";
import { ACADIA_BUCKET, linkedKpiKeys } from "@/lib/team/acadia";
import { AuditAction, record } from "@/lib/team/audit";
import { loadMemberRef } from "@/lib/team/context";
import { dateToDayKey, dayKeyToDate, type DayRange } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import { forbidden, invalid, notFound } from "@/lib/team/errors";
import { canConfigure, canRecordKpi, canSeeKpi, canSeeMember, REVENUE_KPIS, type Actor } from "@/lib/team/rbac";
import {
  kpiDefinitionSchema,
  recordKpiSchema,
  type KpiDefinitionInput,
  type RecordKpiInput,
} from "@/lib/team/validation";

/**
 * Moteur KPI.
 *
 * Source unique de vérité : `team_kpi_values`.
 * - Saisies manuelles (CEO ou rôle propriétaire de la catégorie).
 * - Compteurs de tâches : une ligne agrégée par membre/KPI/jour (bucketKey).
 * - Chiffres réels d'ACADIA : inscriptions, payants, recettes… (lib/team/acadia.ts). Un KPI
 *   alimenté ainsi refuse les saisies manuelles et les compteurs de tâches (double compte).
 * Les mesures (objectifs, missions, tableaux de bord) sont des agrégations SQL.
 */

export type MeasureDimension =
  | { kind: "COMPANY" }
  | { kind: "TEAM"; teamId: string }
  | { kind: "INDIVIDUAL"; memberId: string }
  | { kind: "CAMPAIGN"; segment: string }
  | { kind: "ROLE"; role: TeamRole };

export type MeasureRequest = { kpiKey: string; range: DayRange; dimension: MeasureDimension };

type GroupedRow = {
  kpiKey: string;
  date: string;
  segment: string | null;
  teamId: string | null;
  memberId: string | null;
  role: TeamRole | null;
  value: number;
};

function matchesDimension(row: GroupedRow, dimension: MeasureDimension): boolean {
  switch (dimension.kind) {
    case "COMPANY":
      return true;
    case "TEAM":
      return row.teamId === dimension.teamId;
    case "INDIVIDUAL":
      return row.memberId === dimension.memberId;
    case "CAMPAIGN":
      return row.segment === dimension.segment;
    case "ROLE":
      return row.role === dimension.role;
  }
}

/**
 * Mesure plusieurs KPI en une seule agrégation SQL (pas de N+1).
 * Renvoie null pour un KPI inconnu ou désactivé.
 * SUM : somme sur la plage. LAST : valeur du jour le plus récent de la plage.
 */
export async function measureMany(db: DbClient, requests: MeasureRequest[]): Promise<(number | null)[]> {
  if (requests.length === 0) return [];

  const keys = [...new Set(requests.map((request) => request.kpiKey))];
  const start = requests.reduce((min, request) => (request.range.start < min ? request.range.start : min), requests[0].range.start);
  const end = requests.reduce((max, request) => (request.range.end > max ? request.range.end : max), requests[0].range.end);

  const [kpis, grouped] = await Promise.all([
    db.kpi.findMany({ where: { key: { in: keys }, enabled: true }, select: { key: true, aggregation: true } }),
    db.kpiValue.groupBy({
      by: ["kpiKey", "date", "segment", "teamId", "memberId", "role"],
      where: { kpiKey: { in: keys }, date: { gte: dayKeyToDate(start), lte: dayKeyToDate(end) } },
      _sum: { value: true },
    }),
  ]);

  const aggregation = new Map(kpis.map((kpi) => [kpi.key, kpi.aggregation]));
  const rows: GroupedRow[] = grouped.map((row) => ({
    kpiKey: row.kpiKey,
    date: dateToDayKey(row.date),
    segment: row.segment,
    teamId: row.teamId,
    memberId: row.memberId,
    role: row.role,
    value: row._sum.value ?? 0,
  }));

  return requests.map((request) => {
    const mode = aggregation.get(request.kpiKey);
    if (!mode) return null;

    const matching = rows.filter(
      (row) =>
        row.kpiKey === request.kpiKey &&
        row.date >= request.range.start &&
        row.date <= request.range.end &&
        matchesDimension(row, request.dimension),
    );

    if (mode === "SUM") {
      return matching.reduce((total, row) => total + row.value, 0);
    }

    if (matching.length === 0) return null;
    const latest = matching.reduce((max, row) => (row.date > max ? row.date : max), matching[0].date);
    return matching.filter((row) => row.date === latest).reduce((total, row) => total + row.value, 0);
  });
}

/**
 * Totaux entreprise de plusieurs KPI sur une plage, agrégés directement en SQL.
 * Plus économique que `measureMany` pour les longues plages (cumul).
 */
export async function companyTotals(db: DbClient, keys: string[], range: DayRange): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>(keys.map((key) => [key, null]));
  if (keys.length === 0) return result;

  const kpis = await db.kpi.findMany({ where: { key: { in: keys }, enabled: true }, select: { key: true, aggregation: true } });
  const sumKeys = kpis.filter((kpi) => kpi.aggregation === "SUM").map((kpi) => kpi.key);
  const lastKeys = kpis.filter((kpi) => kpi.aggregation === "LAST").map((kpi) => kpi.key);
  const dateFilter = { gte: dayKeyToDate(range.start), lte: dayKeyToDate(range.end) };

  const [sums, latestDates] = await Promise.all([
    sumKeys.length
      ? db.kpiValue.groupBy({ by: ["kpiKey"], where: { kpiKey: { in: sumKeys }, date: dateFilter }, _sum: { value: true } })
      : Promise.resolve([]),
    lastKeys.length
      ? db.kpiValue.groupBy({ by: ["kpiKey"], where: { kpiKey: { in: lastKeys }, date: dateFilter }, _max: { date: true } })
      : Promise.resolve([]),
  ]);

  for (const key of sumKeys) {
    result.set(key, sums.find((row) => row.kpiKey === key)?._sum.value ?? 0);
  }

  const latest = await Promise.all(
    latestDates
      .filter((row) => row._max.date)
      .map((row) =>
        db.kpiValue.aggregate({
          where: { kpiKey: row.kpiKey, date: row._max.date as Date },
          _sum: { value: true },
        }).then((aggregate) => [row.kpiKey, aggregate._sum.value ?? null] as const),
      ),
  );
  for (const [key, value] of latest) result.set(key, value);

  return result;
}

/**
 * Répercute la progression d'un compteur de tâche sur le KPI lié.
 * Idempotent par construction : une seule ligne par (KPI, jour, membre).
 */
export async function applyTaskMetricDelta(
  db: DbClient,
  input: {
    kpiKey: string | null;
    today: string;
    memberId: string;
    teamId: string | null;
    role: TeamRole;
    delta: number;
  },
): Promise<void> {
  if (!input.kpiKey || input.delta === 0) return;

  const kpi = await db.kpi.findUnique({ where: { key: input.kpiKey }, select: { enabled: true, aggregation: true } });
  if (!kpi || !kpi.enabled || kpi.aggregation !== "SUM") return;
  if (await db.kpiValue.findFirst({ where: { kpiKey: input.kpiKey, bucketKey: { startsWith: ACADIA_BUCKET } }, select: { id: true } })) return;

  const bucketKey = `${input.kpiKey}|${input.today}|${input.memberId}`;

  await db.kpiValue.upsert({
    where: { bucketKey },
    create: {
      kpiKey: input.kpiKey,
      date: dayKeyToDate(input.today),
      value: input.delta,
      scope: "INDIVIDUAL",
      memberId: input.memberId,
      teamId: input.teamId,
      role: input.role,
      source: "SYSTEM",
      bucketKey,
    },
    update: { value: { increment: input.delta } },
  });
}

export async function listKpiDefinitions(db: DbClient, options: { includeDisabled?: boolean } = {}) {
  return db.kpi.findMany({
    where: options.includeDisabled ? undefined : { enabled: true },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { key: "asc" }],
  });
}

export async function recordKpiValue(db: Db, actor: Actor, rawInput: RecordKpiInput) {
  const input = recordKpiSchema.parse(rawInput);

  const kpi = await db.kpi.findUnique({ where: { key: input.kpiKey } });
  if (!kpi || !kpi.enabled) throw invalid("KPI inconnu ou désactivé.");
  if (!canRecordKpi(actor, kpi.category)) throw forbidden("Vous ne pouvez pas saisir ce KPI.");
  if ((await linkedKpiKeys(db)).has(kpi.key)) throw invalid("Ce KPI est relevé automatiquement sur la plateforme ACADIA : il ne se saisit pas à la main.");

  let memberId: string | null = null;
  let teamId: string | null = null;
  let segment: string | null = null;
  let role: TeamRole | null = null;

  switch (input.scope) {
    case "INDIVIDUAL": {
      memberId = input.memberId ?? actor.id;
      if (memberId !== actor.id && actor.role !== "CEO") throw forbidden();
      const member = await db.member.findUnique({ where: { id: memberId }, select: { role: true } });
      if (!member) throw invalid("Membre inconnu.");
      role = member.role;
      break;
    }
    case "TEAM": {
      if (!input.teamId) throw invalid("Équipe requise.");
      const team = await db.team.findUnique({ where: { id: input.teamId }, select: { id: true } });
      if (!team) throw invalid("Équipe inconnue.");
      teamId = team.id;
      break;
    }
    case "CAMPAIGN": {
      if (!input.segment) throw invalid("Segment requis.");
      segment = input.segment;
      break;
    }
    case "COMPANY":
      break;
  }

  // Montants monétaires arrondis au centime côté serveur (pas de fractions de centime en base).
  const amount = kpi.unit === "USD" ? Math.round(input.value * 100) / 100 : input.value;

  return db.$transaction(async (tx) => {
    const value = await tx.kpiValue.create({
      data: {
        kpiKey: kpi.key,
        date: dayKeyToDate(input.date),
        value: amount,
        scope: input.scope,
        memberId,
        teamId,
        segment,
        role,
        source: "MANUAL",
        note: input.note ?? null,
        recordedById: actor.id,
      },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.KPI_RECORDED,
      entityType: "KpiValue",
      entityId: value.id,
      metadata: { kpiKey: kpi.key, value: amount, date: input.date, scope: input.scope },
    });
    return value;
  });
}

/** Suppression d'une saisie manuelle erronée (CEO). Les agrégats de tâches ne sont pas supprimables. */
export async function deleteKpiValue(db: Db, actor: Actor, valueId: string) {
  if (actor.role !== "CEO") throw forbidden();
  const value = await db.kpiValue.findUnique({ where: { id: valueId } });
  if (!value || value.source !== "MANUAL") throw notFound();
  await db.$transaction(async (tx) => {
    await tx.kpiValue.delete({ where: { id: valueId } });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.CONFIG_UPDATED,
      entityType: "KpiValue",
      entityId: valueId,
      metadata: { deleted: true, kpiKey: value.kpiKey, value: value.value },
    });
  });
}

export async function listRecentKpiEntries(db: DbClient, actor: Actor, limit = 20) {
  return db.kpiValue.findMany({
    where: { source: "MANUAL", ...(canSeeKpi(actor, REVENUE_KPIS[0]) ? {} : { kpiKey: { notIn: [...REVENUE_KPIS] } }) },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { kpi: { select: { name: true, unit: true } } },
  });
}

export type KpiSummaryRow = {
  key: string;
  name: string;
  category: KpiCategory;
  unit: string | null;
  lowerIsBetter: boolean;
  value: number | null;
};

/**
 * Valeurs de tous les KPI actifs pour une période et une dimension.
 * Visibilité : entreprise/campagne/rôle pour tous ; équipe et individu selon le RBAC.
 */
export async function kpiSummary(
  db: Db,
  actor: Actor,
  input: { range: DayRange; dimension: MeasureDimension },
): Promise<KpiSummaryRow[]> {
  const { dimension } = input;

  if (dimension.kind === "INDIVIDUAL") {
    const target = await loadMemberRef(db, dimension.memberId);
    if (!target || !canSeeMember(actor, target)) throw notFound();
  }
  if (dimension.kind === "TEAM") {
    const allowed =
      actor.role === "CEO" || actor.role === "HR" || actor.teamIds.includes(dimension.teamId);
    if (!allowed) throw notFound();
  }

  const kpis = (await listKpiDefinitions(db)).filter((kpi) => canSeeKpi(actor, kpi.key));
  const values = await measureMany(
    db,
    kpis.map((kpi) => ({ kpiKey: kpi.key, range: input.range, dimension })),
  );

  return kpis.map((kpi, index) => ({
    key: kpi.key,
    name: kpi.name,
    category: kpi.category,
    unit: kpi.unit,
    lowerIsBetter: kpi.lowerIsBetter,
    value: values[index],
  }));
}

export async function upsertKpiDefinition(db: Db, actor: Actor, rawInput: KpiDefinitionInput) {
  if (!canConfigure(actor)) throw forbidden();
  const input = kpiDefinitionSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    const kpi = await tx.kpi.upsert({
      where: { key: input.key },
      create: { ...input, unit: input.unit ?? null },
      update: { ...input, unit: input.unit ?? null },
    });
    await record(tx, {
      actorId: actor.id,
      action: AuditAction.CONFIG_UPDATED,
      entityType: "Kpi",
      entityId: kpi.key,
      metadata: input,
    });
    return kpi;
  });
}
