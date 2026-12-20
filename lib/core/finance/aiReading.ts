/**
 * Lecture d'un PDF ou d'une photo d'états financiers par l'IA : forme de la réponse, contrôle et conversion
 * vers la même proposition que l'import Excel. L'IA recopie les montants TELS QU'ILS SONT ÉCRITS ; c'est ACADIA
 * qui les convertit en nombres, et les contrôles comptables qui signalent une lecture incohérente.
 */
import { z } from "zod";

import { runChecks } from "./checks";
import { resolveRelativeColumns, type SourceLine, type StatementProposal, type StatementSource } from "./importStatements";
import { formatAmount, parseAmount } from "./numbers";
import { newExercise } from "./statements";
import { POSTE_BY_CODE } from "./syscohada/chart";
import type { AmountUnit, FinanceDossier } from "./types";

export const READING_LIMITS = {
  /** Corps d'une requête : limite de l'hébergeur (4,5 Mo), marge comprise. */
  maxBytes: 4 * 1024 * 1024,
  maxPhotos: 8,
  maxPdfPages: 15,
  readingsPerDay: 20,
} as const;

export const aiReadingSchema = z.object({
  columns: z.array(z.object({ id: z.string().max(20), title: z.string().max(120), year: z.number().int().min(1990).max(2100).nullable() })).max(12),
  unit: z.enum(["unites", "milliers", "millions"]).nullable(),
  currency: z.enum(["CDF", "USD"]).nullable(),
  company: z.string().max(200).nullable(),
  lines: z
    .array(
      z.object({
        page: z.number().int().min(1).max(200),
        section: z.enum(["actif", "passif", "cr", "tft"]).nullable(),
        code: z.string().max(10).nullable(),
        label: z.string().max(300),
        amounts: z.array(z.object({ column: z.string().max(20), text: z.string().max(60), sure: z.boolean() })).max(12),
      }),
    )
    .max(600),
});
export type AiReading = z.infer<typeof aiReadingSchema>;

const UNITS: Record<"unites" | "milliers" | "millions", AmountUnit> = { unites: 1, milliers: 1000, millions: 1_000_000 };
const UNSURE = "Chiffre difficile à lire sur le document.";

/** Réponse de l'IA → lignes sources. `page` : numéro de la photo quand chaque page est une photo séparée. */
export function sourceFromReading(reading: AiReading, photo: number | null = null): StatementSource {
  const notes: string[] = [];
  const keyOf = new Map<string, string>();
  const columns: StatementSource["columns"] = [];
  for (const c of reading.columns) {
    const back = /\bN\s*[-–−]\s*(\d)\b/.exec(c.title)?.[1];
    const key = c.year !== null ? String(c.year) : back ? `N-${back}` : /\bN\b(?![°º'’])/.test(c.title) ? "N-0" : `${photo ?? 1}-${c.id}`;
    keyOf.set(c.id, key);
    if (!columns.some((x) => x.key === key)) columns.push({ key, year: c.year, title: c.title || key });
  }
  const lines: SourceLine[] = reading.lines.map((l) => {
    const where = `page ${photo ?? l.page}`;
    const code = l.code && /^[A-Z]{2}$/.test(l.code.trim().toUpperCase()) ? l.code.trim().toUpperCase() : null;
    const line: SourceLine = { where, section: l.section, code: code && POSTE_BY_CODE[code] ? code : null, label: l.label, amounts: {} };
    for (const a of l.amounts) {
      const key = keyOf.get(a.column);
      if (!key) continue;
      const parsed = parseAmount(a.text);
      if (!parsed.ok) {
        notes.push(`${where} (« ${l.label} ») : « ${a.text.slice(0, 30)} » n'est pas un montant lisible ; le poste est laissé vide.`);
        continue;
      }
      if (parsed.value === null) continue;
      // Sur une photo, « 1.234 » peut aussi être « 1,234 » ou « 1 234 » mal lu : à confirmer.
      const doubt = [a.sure ? null : UNSURE, parsed.ambiguous ? `Écrit « ${a.text.trim()} » : lu ${formatAmount(parsed.value)}.` : null].filter(Boolean).join(" ");
      line.amounts[key] ??= { value: parsed.value, ...(doubt ? { doubt } : {}) };
    }
    return line;
  });
  return { columns, lines, notes: [...new Set(notes)], unit: reading.unit ? UNITS[reading.unit] : null, currency: reading.currency, company: reading.company?.trim() || null };
}

/** Réunit plusieurs pages lues séparément. Une unité ou une monnaie contradictoire est laissée au choix de l'étudiant. */
export function mergeSources(sources: StatementSource[]): StatementSource {
  const agreed = <T>(values: Array<T | null>): T | null => {
    const distinct = [...new Set(values.filter((v): v is T => v !== null))];
    return distinct.length === 1 ? distinct[0] : null;
  };
  const columns = new Map(sources.flatMap((s) => s.columns).map((c) => [c.key, c]));
  return resolveRelativeColumns({
    columns: [...columns.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)),
    lines: sources.flatMap((s) => s.lines),
    notes: [...new Set(sources.flatMap((s) => s.notes))],
    unit: agreed(sources.map((s) => s.unit)),
    currency: agreed(sources.map((s) => s.currency)),
    company: sources.find((s) => s.company)?.company ?? null,
  });
}

/**
 * Un total qui ne tombe pas juste révèle souvent un chiffre mal lu : le total est ajouté aux montants à confirmer,
 * avec la liste des postes à relire.
 */
export function withReadingChecks(proposal: StatementProposal): StatementProposal {
  const doubts = [...proposal.doubts];
  proposal.columns.forEach((column, i) => {
    const exercise = newExercise(2000 + i, "x");
    const values = Object.fromEntries(Object.entries(proposal.values[column.key]).map(([code, a]) => [code, a.value]));
    const dossier: FinanceDossier = { company: { name: "", sector: "autre", currency: "CDF", currencyOther: "", unit: 1, city: "" }, exercises: [exercise], values: { x: values }, origins: {}, corrections: [] };
    for (const check of runChecks(dossier)) {
      if (check.status !== "gap" || check.severity !== "blocking" || !check.codes.length) continue;
      const code = check.codes.find((c) => c in values);
      if (!code) continue;
      const others = check.codes.filter((c) => c !== code && c in values);
      const message = `${check.explanation} Un chiffre a pu être mal lu${others.length ? ` : relisez aussi ${others.map((c) => `${POSTE_BY_CODE[c].label} (${c}, lu ${formatAmount(values[c])})`).join(", ")}` : ""}.`;
      const existing = doubts.findIndex((d) => d.column === column.key && d.code === code);
      if (existing >= 0) doubts[existing] = { ...doubts[existing], message: `${doubts[existing].message} ${message}` };
      else doubts.push({ id: `${column.key}:${code}`, column: column.key, code, value: values[code], message });
    }
  });
  return { ...proposal, doubts };
}
