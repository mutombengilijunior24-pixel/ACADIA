import { INSTITUTIONS, institutionLabel } from "@/lib/core/stages/institutions";
import { dateToDayKey, dayKeyToDate } from "@/lib/team/dates";
import type { Db, DbClient } from "@/lib/team/db";
import type { DefaultKpi } from "@/lib/team/defaults";

/**
 * Indicateurs alimentés automatiquement par la plateforme ACADIA.
 *
 * Les totaux réels (inscriptions, paiements confirmés, enquêtes) sont recopiés dans
 * `team_kpi_values` sous des lignes réservées (bucketKey « acadia|… »). Objectifs, missions
 * et tableaux de bord les lisent donc comme n'importe quel autre KPI, sans règle spéciale.
 *
 * Chaque passage recalcule tout l'historique : un paiement annulé disparaît du jour où il
 * avait été compté, et deux passages simultanés ne créent jamais de doublon.
 */

export type DayFact = { day: string; institution: string | null; count: number };
export type PaymentFact = { payer: string; usd: number; day: string; institution: string | null };

export type AcadiaFacts = {
  /** Tous les comptes créés, tous rôles confondus. */
  accounts: DayFact[];
  students: DayFact[];
  /** Premier jour où l'étudiant a créé une enquête ou une interprétation. */
  activated: DayFact[];
  published: DayFact[];
  answers: DayFact[];
  /** Paiements confirmés (questionnaire, interprétation, stage), du plus ancien au plus récent. */
  payments: PaymentFact[];
};

/** Définitions liées : créées si elles manquent, jamais réécrites si le CEO les a modifiées. */
export const LINKED_KPIS: DefaultKpi[] = [
  { key: "registrations", name: "Inscriptions", category: "MARKETING" },
  { key: "users_total", name: "Nouveaux utilisateurs", category: "BUSINESS" },
  { key: "users_activated", name: "Utilisateurs activés", category: "BUSINESS" },
  { key: "activation_rate", name: "Taux d'activation", category: "MARKETING", unit: "%", aggregation: "LAST" },
  { key: "paying_users", name: "Nouveaux payants", category: "BUSINESS" },
  { key: "revenue_total", name: "Chiffre d'affaires", category: "BUSINESS", unit: "USD" },
  { key: "average_revenue_per_payer", name: "Revenu moyen par payant", category: "BUSINESS", unit: "USD", aggregation: "LAST" },
  { key: "repeat_purchase_rate", name: "Taux de réachat", category: "BUSINESS", unit: "%", aggregation: "LAST" },
  { key: "surveys_published", name: "Questionnaires publiés", category: "PRODUCT" },
  { key: "survey_answers", name: "Réponses récoltées", category: "PRODUCT" },
];

/** Préfixe des lignes réservées à ACADIA dans `team_kpi_values`. */
export const ACADIA_BUCKET = "acadia|";
const cents = (value: number) => Math.round(value * 100) / 100;

const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const ACRONYMS = new Map(INSTITUTIONS.flatMap((i) => [i.acronym, i.name ?? "", institutionLabel(i)].filter(Boolean).map((label) => [plain(label), i.acronym] as const)));

/**
 * « UNILU — Université de Lubumbashi », « université de lubumbashi », « UNILU / Économie » → « UNILU ».
 * Les sigles suivis par le Team OS (objectifs par université) sont reconnus même hors de la liste.
 */
export function segmentOf(institution: string | null, known: readonly string[] = []): string | null {
  if (!institution) return null;
  const text = plain(institution);
  const exact = ACRONYMS.get(text);
  if (exact) return exact;
  const words = text.split(" ");
  return [...known, ...INSTITUTIONS.map((i) => i.acronym)].find((acronym) => words.includes(plain(acronym))) ?? null;
}

export type AcadiaKpiRow = { kpiKey: string; day: string; segment: string | null; value: number };

/** Lignes attendues dans `team_kpi_values`. Le jour même est toujours présent, même à zéro. */
export function acadiaKpiRows(facts: AcadiaFacts, today: string, segments: readonly string[] = []): AcadiaKpiRow[] {
  const rows = new Map<string, AcadiaKpiRow>();
  const add = (kpiKey: string, day: string, segment: string | null, value: number) => {
    const key = `${kpiKey}|${day}|${segment ?? ""}`;
    const row = rows.get(key);
    if (row) row.value = cents(row.value + value);
    else rows.set(key, { kpiKey, day, segment, value: cents(value) });
  };
  const set = (kpiKey: string, day: string, value: number) => rows.set(`${kpiKey}|${day}|`, { kpiKey, day, segment: null, value: cents(value) });

  for (const kpiKey of ["registrations", "users_total", "users_activated", "paying_users", "revenue_total", "surveys_published", "survey_answers"]) add(kpiKey, today, null, 0);

  const spread = (kpiKey: string, list: DayFact[]) => {
    for (const fact of list) add(kpiKey, fact.day, segmentOf(fact.institution, segments), fact.count);
  };
  spread("registrations", facts.accounts);
  spread("users_total", facts.students);
  spread("users_activated", facts.activated);
  spread("surveys_published", facts.published);
  spread("survey_answers", facts.answers);

  // Taux d'activation : cumul des activés sur cumul des étudiants, à chaque jour où l'un des deux change.
  const perDay = (list: DayFact[]) => {
    const map = new Map<string, number>();
    for (const fact of list) map.set(fact.day, (map.get(fact.day) ?? 0) + fact.count);
    return map;
  };
  const students = perDay(facts.students);
  const activated = perDay(facts.activated);
  let totalStudents = 0;
  let totalActivated = 0;
  for (const day of [...new Set([...students.keys(), ...activated.keys(), today])].sort()) {
    totalStudents += students.get(day) ?? 0;
    totalActivated += activated.get(day) ?? 0;
    if (totalStudents > 0) set("activation_rate", day, (totalActivated / totalStudents) * 100);
  }

  const purchases = new Map<string, number>();
  let revenue = 0;
  const ratios = (day: string) => {
    if (purchases.size === 0) return;
    set("average_revenue_per_payer", day, revenue / purchases.size);
    set("repeat_purchase_rate", day, ([...purchases.values()].filter((n) => n > 1).length / purchases.size) * 100);
  };
  for (const payment of [...facts.payments].sort((a, b) => a.day.localeCompare(b.day))) {
    const segment = segmentOf(payment.institution, segments);
    const before = purchases.get(payment.payer) ?? 0;
    purchases.set(payment.payer, before + 1);
    revenue += payment.usd;
    add("revenue_total", payment.day, segment, payment.usd);
    if (before === 0) add("paying_users", payment.day, segment, 1);
    ratios(payment.day);
  }
  ratios(today);

  return [...rows.values()];
}

const bucketOf = (row: AcadiaKpiRow) => `${ACADIA_BUCKET}${row.kpiKey}|${row.day}|${row.segment ?? ""}`;

export type SyncResult = { written: number; removed: number };

/** Met `team_kpi_values` en accord avec les chiffres réels : écrit les écarts, retire les lignes devenues fausses. */
export async function syncAcadiaKpis(db: Db, facts: AcadiaFacts, today: string): Promise<SyncResult> {
  const known = await db.goal.findMany({ where: { segment: { not: null } }, select: { segment: true }, distinct: ["segment"] });
  const wanted = new Map(acadiaKpiRows(facts, today, known.map((goal) => goal.segment as string)).map((row) => [bucketOf(row), row]));

  const [defined, lastOrder, existing] = await Promise.all([
    db.kpi.findMany({ where: { key: { in: LINKED_KPIS.map((kpi) => kpi.key) } }, select: { key: true } }),
    db.kpi.aggregate({ _max: { sortOrder: true } }),
    db.kpiValue.findMany({ where: { bucketKey: { startsWith: ACADIA_BUCKET } }, select: { bucketKey: true, value: true } }),
  ]);
  const definedKeys = new Set(defined.map((kpi) => kpi.key));
  const missing = LINKED_KPIS.filter((kpi) => !definedKeys.has(kpi.key));
  if (missing.length > 0) {
    await db.kpi.createMany({
      data: missing.map((kpi, index) => ({
        key: kpi.key,
        name: kpi.name,
        category: kpi.category,
        unit: kpi.unit ?? null,
        aggregation: kpi.aggregation ?? "SUM",
        sortOrder: (lastOrder._max.sortOrder ?? 0) + index + 1,
      })),
      skipDuplicates: true,
    });
  }

  const current = new Map(existing.map((row) => [row.bucketKey as string, row.value]));
  const stale = [...current.keys()].filter((key) => !wanted.has(key));
  const created = [...wanted].filter(([key]) => !current.has(key));
  const changed = [...wanted].filter(([key, row]) => current.has(key) && current.get(key) !== row.value);

  if (stale.length > 0) await db.kpiValue.deleteMany({ where: { bucketKey: { in: stale } } });
  if (created.length > 0) {
    await db.kpiValue.createMany({
      data: created.map(([bucketKey, row]) => ({
        kpiKey: row.kpiKey,
        date: dayKeyToDate(row.day),
        value: row.value,
        scope: row.segment ? ("CAMPAIGN" as const) : ("COMPANY" as const),
        segment: row.segment,
        source: "SYSTEM" as const,
        bucketKey,
      })),
      skipDuplicates: true,
    });
  }
  for (const [bucketKey, row] of changed) await db.kpiValue.updateMany({ where: { bucketKey }, data: { value: row.value } });

  return { written: created.length + changed.length, removed: stale.length };
}

/**
 * KPI réellement alimentés par ACADIA dans cette base : leur saisie manuelle est fermée,
 * sinon le même paiement ou la même inscription compterait deux fois.
 */
export async function linkedKpiKeys(db: DbClient): Promise<Set<string>> {
  const rows = await db.kpiValue.findMany({ where: { bucketKey: { startsWith: ACADIA_BUCKET } }, select: { kpiKey: true }, distinct: ["kpiKey"] });
  return new Set(rows.map((row) => row.kpiKey));
}

/** Dernier jour où les chiffres ont été relevés (la ligne du jour est toujours écrite). */
export async function lastSyncedDay(db: DbClient): Promise<string | null> {
  const row = await db.kpiValue.findFirst({ where: { bucketKey: { startsWith: `${ACADIA_BUCKET}registrations|` } }, orderBy: { date: "desc" }, select: { date: true } });
  return row ? dateToDayKey(row.date) : null;
}
