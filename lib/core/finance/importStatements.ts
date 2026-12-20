/**
 * Import d'états financiers : un classeur Excel (ou CSV) devient une PROPOSITION que l'étudiant vérifie.
 * Rien n'est deviné en silence : une ligne non reconnue est montrée, un montant douteux doit être confirmé,
 * un poste absent reste vide. La lecture d'un PDF ou d'une photo (IA) aboutit à la même proposition.
 */
import type { RawValue } from "@/lib/core/data/types";
import { fold } from "@/lib/core/understanding/text";

import { matchLine, sectionOfTitle } from "./matching";
import { detectCurrency, detectUnit, formatAmount, parseAmount } from "./numbers";
import { emptyDossier, newExercise, setValue } from "./statements";
import { POSTE_BY_CODE, STATEMENT_LABELS, STATEMENT_OF, type SectionId, type StatementId } from "./syscohada/chart";
import { MAX_EXERCISES, type AmountUnit, type Currency, type FinanceDossier, type ValueOrigin } from "./types";

/* ------------------------------------ Lignes lues (Excel ou IA) ------------------------------------ */

export interface SourceAmount {
  value: number;
  /** Raison de vérifier ce montant en particulier. */
  doubt?: string;
}

export interface SourceLine {
  /** Où la ligne a été lue (« feuille Bilan, ligne 12 », « page 2 »). */
  where: string;
  section: SectionId | null;
  code: string | null;
  label: string;
  /** Colonne (exercice) → montant. */
  amounts: Record<string, SourceAmount>;
}

export interface SourceColumn {
  key: string;
  year: number | null;
  /** Titre lu dans le document (« N-1 », « 31/12/2023 »). */
  title: string;
}

export interface StatementSource {
  columns: SourceColumn[];
  lines: SourceLine[];
  notes: string[];
  unit: AmountUnit | null;
  currency: Currency | null;
  company: string | null;
}

/* ------------------------------------ Proposition ------------------------------------ */

export interface ReadAmount {
  value: number;
  where: string;
}

export interface ImportDoubt {
  id: string;
  column: string;
  code: string;
  value: number;
  message: string;
}

export interface UnknownLine {
  id: string;
  where: string;
  label: string;
  section: SectionId | null;
  amounts: Record<string, number>;
  suggestion: string | null;
}

export interface StatementProposal {
  columns: SourceColumn[];
  /** Colonne → code → montant lu. */
  values: Record<string, Record<string, ReadAmount>>;
  unknown: UnknownLine[];
  doubts: ImportDoubt[];
  notes: string[];
  unit: AmountUnit | null;
  currency: Currency | null;
  company: string | null;
}

const YEAR_MIN = 1990;
const YEAR_MAX = 2100;
const cents = (n: number) => Math.round(n * 100) / 100;

/** Rapproche chaque ligne d'un poste et réunit les montants ; les cas incertains deviennent des points à confirmer. */
export function buildProposal(source: StatementSource): StatementProposal {
  const notes = [...source.notes];
  const values: StatementProposal["values"] = Object.fromEntries(source.columns.map((c) => [c.key, {}]));
  const doubts: ImportDoubt[] = [];
  const unknown: UnknownLine[] = [];
  const oldCodes: string[] = [];
  const doubt = (column: string, code: string, value: number, message: string) => {
    const id = `${column}:${code}`;
    const existing = doubts.find((d) => d.id === id);
    if (existing) existing.message = `${existing.message} ${message}`;
    else doubts.push({ id, column, code, value, message });
  };

  for (const line of source.lines) {
    const entries = Object.entries(line.amounts);
    if (!entries.length) continue;
    const match = matchLine(line.label, line.code, line.section);
    if (!match.code) {
      unknown.push({ id: `l${unknown.length}`, where: line.where, label: line.label.trim() || line.code || "Ligne sans libellé", section: line.section, amounts: Object.fromEntries(entries.map(([k, a]) => [k, a.value])), suggestion: match.suggestion });
      continue;
    }
    if (match.codeMismatch && line.code) oldCodes.push(line.code);
    for (const [column, amount] of entries) {
      const current = values[column][match.code];
      if (current) {
        if (current.value !== amount.value) doubt(column, match.code, current.value, `Deux montants différents dans votre document : ${formatAmount(current.value)} (${current.where}) et ${formatAmount(amount.value)} (${line.where}).`);
        continue;
      }
      values[column][match.code] = { value: cents(amount.value), where: line.where };
      if (amount.doubt) doubt(column, match.code, cents(amount.value), amount.doubt);
    }
  }
  if (oldCodes.length) notes.push(`Certains codes du document (${[...new Set(oldCodes)].slice(0, 6).join(", ")}) ne sont pas ceux du SYSCOHADA révisé : ces lignes ont été reconnues par leur libellé.`);

  for (const { key } of source.columns) {
    const column = values[key];
    for (const statement of ["bilan", "cr", "tft"] as StatementId[]) {
      const codes = Object.keys(column).filter((c) => STATEMENT_OF[POSTE_BY_CODE[c].section] === statement);
      // Un état resté à zéro (modèle non rempli) n'est pas un état fourni.
      if (codes.length && codes.every((c) => column[c].value === 0)) {
        codes.forEach((c) => delete column[c]);
        continue;
      }
      normalizeSigns(column, codes, (message) => notes.includes(message) || notes.push(message));
    }
  }
  for (const d of doubts) d.value = values[d.column][d.code]?.value ?? d.value;
  // Une colonne sans aucun montant retenu n'est pas un exercice.
  const columns = source.columns.filter((c) => Object.keys(values[c.key]).length || unknown.some((u) => c.key in u.amounts));
  return { columns, values, unknown, doubts: doubts.filter((d) => d.code in values[d.column]), notes, unit: source.unit, currency: source.currency, company: source.company };
}

/**
 * Charges et décaissements : ACADIA les attend sans signe. Quand le document les écrit en négatif, le signe est
 * retiré — et, par cohérence, les variations de stocks du même état sont inversées.
 */
function normalizeSigns(column: Record<string, ReadAmount>, codes: string[], note: (message: string) => void): void {
  const charges = codes.filter((c) => POSTE_BY_CODE[c].kind === "poste" && POSTE_BY_CODE[c].sign === -1);
  const fixed = charges.filter((c) => !POSTE_BY_CODE[c].signed && column[c].value !== 0);
  const negative = fixed.filter((c) => column[c].value < 0);
  if (!negative.length || negative.length <= fixed.length / 2) return;
  for (const c of charges) column[c] = { ...column[c], value: column[c].value === 0 ? 0 : -column[c].value };
  note("Votre document écrit les charges ou les décaissements en négatif : le signe a été retiré, car ACADIA l'applique lui-même.");
}

/* ------------------------------------ Application au dossier ------------------------------------ */

export interface ImportChoices {
  /** Colonne → année de clôture de l'exercice ; null = colonne ignorée ; undefined = année à indiquer. */
  years: Record<string, number | null | undefined>;
  /** Ligne non reconnue → poste choisi (montants ajoutés à ce poste), ou null pour l'ignorer. */
  assignments: Record<string, string | null>;
  /** Point à confirmer → montant retenu (null = laisser vide). */
  confirmed: Record<string, number | null>;
  unit: AmountUnit | null;
  currency: Currency | null;
}

export function importProblems(proposal: StatementProposal, choices: ImportChoices): string[] {
  const problems: string[] = [];
  const kept = proposal.columns.filter((c) => choices.years[c.key] !== null);
  const years = kept.map((c) => choices.years[c.key]);
  if (!kept.length) problems.push("Gardez au moins un exercice.");
  if (years.some((y) => y === undefined || !Number.isInteger(y) || y! < YEAR_MIN || y! > YEAR_MAX)) problems.push("Indiquez l'année de chaque exercice.");
  else if (new Set(years).size !== years.length) problems.push("Deux colonnes portent la même année.");
  const waiting = proposal.doubts.filter((d) => choices.years[d.column] !== null && !(d.id in choices.confirmed)).length;
  if (waiting) problems.push(`${waiting} montant(s) à confirmer.`);
  return problems;
}

/** Reporte la proposition dans la grille. Les exercices déjà saisis sont conservés ; un poste lu remplace le poste saisi. */
export function applyImport(current: FinanceDossier, proposal: StatementProposal, choices: ImportChoices, origin: Extract<ValueOrigin, "import" | "ia">, fromScratch: boolean): FinanceDossier {
  let dossier: FinanceDossier = fromScratch ? { ...emptyDossier(), company: { ...emptyDossier().company, sector: current.company.sector } } : current;
  const touched = new Set<string>();
  for (const column of proposal.columns) {
    const year = choices.years[column.key];
    if (!year) continue;
    const amounts: Record<string, number> = Object.fromEntries(Object.entries(proposal.values[column.key]).map(([code, a]) => [code, a.value]));
    for (const d of proposal.doubts) {
      if (d.column !== column.key || !(d.id in choices.confirmed)) continue;
      const value = choices.confirmed[d.id];
      if (value === null) delete amounts[d.code];
      else amounts[d.code] = value;
    }
    for (const line of proposal.unknown) {
      const code = choices.assignments[line.id];
      if (code && column.key in line.amounts) amounts[code] = cents((amounts[code] ?? 0) + line.amounts[column.key]);
    }
    if (!Object.keys(amounts).length) continue;
    let exercise = dossier.exercises.find((e) => e.end.startsWith(String(year)));
    if (!exercise) {
      if (dossier.exercises.length >= MAX_EXERCISES) continue;
      exercise = newExercise(year, dossier.exercises.some((e) => e.id === `ex-${year}`) ? `ex-${year}-i` : `ex-${year}`);
      dossier = { ...dossier, exercises: [...dossier.exercises, exercise] };
    }
    touched.add(exercise.id);
    for (const [code, value] of Object.entries(amounts)) dossier = setValue(dossier, exercise.id, code, value, origin);
  }
  if (!touched.size) return current;
  // L'exercice vide créé par défaut disparaît s'il n'a servi à rien.
  const exercises = dossier.exercises.filter((e) => touched.has(e.id) || Object.keys(dossier.values[e.id] ?? {}).length > 0);
  return {
    ...dossier,
    exercises,
    company: { ...dossier.company, name: dossier.company.name.trim() || (proposal.company ?? ""), unit: choices.unit ?? dossier.company.unit, currency: choices.currency ?? dossier.company.currency },
  };
}

/** États présents et absents, en clair. */
export function statementsFound(proposal: StatementProposal): { found: string[]; absent: string[] } {
  const present = new Set(Object.values(proposal.values).flatMap((column) => Object.keys(column).map((c) => STATEMENT_OF[POSTE_BY_CODE[c].section])));
  const all = ["bilan", "cr", "tft"] as StatementId[];
  return { found: all.filter((s) => present.has(s)).map((s) => STATEMENT_LABELS[s]), absent: all.filter((s) => !present.has(s)).map((s) => STATEMENT_LABELS[s]) };
}

/* ------------------------------------ Lecture d'un classeur ------------------------------------ */

export interface TableSheet {
  name: string;
  rows: RawValue[][];
}

const textOf = (v: RawValue | undefined): string => (v === null || v === undefined ? "" : typeof v === "object" ? v.iso : String(v)).trim();
const CODE = /^[A-Z]{2}$/;
const codeOf = (v: RawValue | undefined) => {
  const t = textOf(v);
  return CODE.test(t) && POSTE_BY_CODE[t] ? t : null;
};
const isNumeric = (v: RawValue | undefined) => {
  if (typeof v === "number") return true;
  if (typeof v !== "string" || !/\d/.test(v) || /^\d{1,2}[A-Z]/i.test(v.trim())) return false;
  const p = parseAmount(v);
  return p.ok && p.value !== null;
};

interface HeaderPeriod {
  year?: number;
  /** Rang par rapport à l'exercice N (0 = N, 1 = N-1…). */
  back?: number;
  title: string;
}

/** Exercice annoncé dans un en-tête de colonne : « 2023 », « 31/12/2023 », « Exercice N-1 ». */
function periodOf(v: RawValue | undefined): HeaderPeriod | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= YEAR_MIN && v <= YEAR_MAX ? { year: v, title: String(v) } : null;
  const t = textOf(v);
  if (!t || t.length > 80) return null;
  const relative = /\bN\s*[-–−]\s*(\d)\b/.exec(t);
  if (relative) return { back: Number(relative[1]), title: t };
  const years = [...t.matchAll(/(?<!\d)(19[9]\d|20\d{2})(?!\d)/g)].map((m) => Number(m[1]));
  if (years.length) return { year: years.at(-1)!, title: t };
  return /\bN\b(?![°º'’])/.test(t) ? { back: 0, title: t } : null;
}

type ColumnKind = "brut" | "amort" | "net" | "other" | "skip" | null;
function kindOf(text: string): ColumnKind {
  const t = fold(text);
  if (!t) return null;
  if (/\bnotes?\b|\bref\b|\bsens\b|\bsigne\b|variation|\becart|%|\btaux\b|budget|prevision/.test(t) && t.length <= 30) return "skip";
  if (/\bbruts?\b/.test(t)) return "brut";
  if (/\bamort|\bdeprec/.test(t)) return "amort";
  if (/\bnets?\b/.test(t)) return "net";
  return "other";
}

interface Block {
  sheet: TableSheet;
  codeCol: number | null;
  labelCol: number;
  endCol: number;
  firstRow: number;
  lastRow: number;
}

const MIN_LINES = 3;

/** Zones de la feuille qui contiennent un état : repérées par la colonne des codes, sinon par les libellés. */
function blocksOf(sheet: TableSheet): Block[] {
  const width = Math.max(0, ...sheet.rows.map((r) => r.length));
  const section = sectionOfTitle(sheet.name);
  const hits = (test: (v: RawValue | undefined) => boolean) => Array.from({ length: width }, (_, c) => sheet.rows.flatMap((r, i) => (test(r[c]) ? [i] : [])));
  const codes = hits((v) => codeOf(v) !== null);
  const labels = hits((v) => typeof v === "string" && v.trim().length > 3 && matchLine(v, null, section).code !== null);
  const codeCols = codes.flatMap((rows, c) => (rows.length >= MIN_LINES ? [c] : []));
  const starts: Array<{ codeCol: number | null; labelCol: number; rows: number[] }> = [];
  for (const c of codeCols) {
    const next = codeCols.find((x) => x > c) ?? width;
    // Libellés : la colonne de texte la plus remplie à droite du code.
    let labelCol = c + 1;
    let best = -1;
    for (let x = c + 1; x < next; x += 1) {
      const filled = codes[c].filter((r) => textOf(sheet.rows[r][x]).length > 3 && !isNumeric(sheet.rows[r][x])).length;
      if (filled > best) [best, labelCol] = [filled, x];
    }
    starts.push({ codeCol: c, labelCol, rows: [...codes[c], ...labels[labelCol]] });
  }
  labels.forEach((rows, c) => {
    if (rows.length < MIN_LINES) return;
    const covered = starts.some((s, i) => c >= (s.codeCol ?? s.labelCol) && c < (starts[i + 1]?.codeCol ?? width) && s.codeCol !== null);
    if (!covered) starts.push({ codeCol: null, labelCol: c, rows });
  });
  starts.sort((a, b) => (a.codeCol ?? a.labelCol) - (b.codeCol ?? b.labelCol));
  return starts.map((s, i) => ({
    sheet,
    codeCol: s.codeCol,
    labelCol: s.labelCol,
    endCol: i + 1 < starts.length ? (starts[i + 1].codeCol ?? starts[i + 1].labelCol) : width,
    firstRow: Math.min(...s.rows),
    lastRow: Math.max(...s.rows),
  }));
}

interface BlockColumn {
  index: number;
  period: HeaderPeriod | null;
}

/** Colonnes de montants d'une zone, avec l'exercice annoncé par leur en-tête. */
function amountColumns(block: Block, notes: string[]): BlockColumn[] {
  const { sheet, labelCol, endCol, firstRow, lastRow } = block;
  const headerRows = Array.from({ length: Math.min(firstRow, 10) }, (_, i) => firstRow - 1 - i);
  const body = sheet.rows.slice(firstRow, lastRow + 1);
  const candidates: Array<BlockColumn & { kind: ColumnKind; max: number }> = [];
  for (let c = labelCol + 1; c < endCol; c += 1) {
    const numbers = body.flatMap((r) => (isNumeric(r[c]) ? [Math.abs(Number(typeof r[c] === "number" ? r[c] : ((parseAmount(r[c] as string) as { value: number }).value ?? 0)))] : []));
    if (!numbers.length) continue;
    let kind: ColumnKind = null;
    for (const r of headerRows) {
      const k = kindOf(textOf(sheet.rows[r][c]));
      if (k && k !== "other") {
        kind = k;
        break;
      }
    }
    if (kind === "skip") continue;
    candidates.push({ index: c, kind, max: Math.max(...numbers), period: headerPeriod(sheet, headerRows, labelCol, c) });
  }
  let columns = candidates;
  if (columns.some((c) => c.kind === "net")) columns = columns.filter((c) => c.kind !== "brut" && c.kind !== "amort");
  else if (columns.some((c) => c.kind === "brut")) {
    notes.push(`Feuille « ${sheet.name} » : seule la colonne « Brut » a été trouvée. ACADIA a besoin des montants nets : ces colonnes n'ont pas été lues.`);
    columns = columns.filter((c) => c.kind !== "brut" && c.kind !== "amort");
  }
  // Numéros de notes sans en-tête : de petits nombres à côté de vrais montants.
  const biggest = Math.max(0, ...columns.map((c) => c.max));
  return columns.filter((c) => c.period || !(c.max < 100 && biggest >= 1000)).map(({ index, period }) => ({ index, period }));
}

function headerPeriod(sheet: TableSheet, headerRows: number[], labelCol: number, column: number): HeaderPeriod | null {
  for (const r of headerRows) {
    const own = periodOf(sheet.rows[r][column]);
    if (own) return own;
  }
  // Cellules fusionnées : le titre est porté par la première colonne du groupe.
  for (const r of headerRows) {
    for (let c = column - 1; c > labelCol; c -= 1) {
      if (!textOf(sheet.rows[r][c])) continue;
      const p = periodOf(sheet.rows[r][c]);
      if (p) return p;
      break;
    }
  }
  return null;
}

/** Année de l'exercice N, cherchée dans les titres de la feuille puis dans son nom. */
function baseYear(block: Block, amountCols: Set<number>): number | null {
  const years = new Set<number>();
  block.sheet.rows.slice(0, block.firstRow).forEach((row) =>
    row.forEach((v, c) => {
      const p = amountCols.has(c) ? null : periodOf(v);
      if (p?.year) years.add(p.year);
    }),
  );
  if (years.size === 1) return [...years][0];
  return periodOf(block.sheet.name)?.year ?? null;
}

const AMBIGUOUS = "Écrit avec un seul séparateur (ex. « 1.234 ») : lu comme un millier.";

export function readStatementSheets(sheets: TableSheet[], fileName: string): { ok: true; source: StatementSource } | { ok: false; error: string } {
  const notes: string[] = [];
  const blocks = sheets.flatMap(blocksOf);
  if (!blocks.length) return { ok: false, error: "Aucun état financier n'a été reconnu dans ce fichier. Vérifiez qu'il contient un bilan ou un compte de résultat, ou recopiez vos montants dans le modèle ACADIA." };

  const read = blocks.map((block) => ({ block, columns: amountColumns(block, notes) })).filter((b) => b.columns.length);
  if (!read.length) return { ok: false, error: notes[0] ?? "Les libellés sont reconnus, mais aucune colonne de montants n'a été trouvée. Si les montants sont des formules, enregistrez le fichier dans Excel puis réessayez." };

  const bases = read.map(({ block, columns }) => baseYear(block, new Set(columns.map((c) => c.index))));
  const distinct = [...new Set(bases.filter((b): b is number => b !== null))];
  const fallback = distinct.length === 1 ? distinct[0] : distinct.length ? null : (periodOf(fileName.replace(/[_-]/g, " "))?.year ?? null);

  const columns = new Map<string, SourceColumn>();
  const lines: SourceLine[] = [];
  let ambiguous = 0;
  let amounts = 0;
  read.forEach(({ block, columns: cols }, b) => {
    const base = bases[b] ?? fallback;
    const keys = cols.map((column, i) => {
      const { period } = column;
      const back = period?.back ?? (cols.length === 1 && !period ? 0 : null);
      const year = period?.year ?? (back !== null && base !== null ? base - back : null);
      const key = year !== null ? String(year) : back !== null ? `N-${back}` : `${block.sheet.name}-${i + 1}`;
      if (!columns.has(key)) columns.set(key, { key, year, title: period?.title ?? (year !== null ? String(year) : `${block.sheet.name}, colonne ${i + 1}`) });
      return key;
    });
    const { sheet, codeCol, labelCol } = block;
    let section: SectionId | null = sectionOfTitle(sheet.name);
    // Titres placés au-dessus de la zone (« ACTIF », « COMPTE DE RÉSULTAT »).
    for (let r = Math.max(0, block.firstRow - 10); r < block.firstRow; r += 1) {
      for (const c of [codeCol, labelCol]) if (c !== null) section = sectionOfTitle(textOf(sheet.rows[r][c])) ?? section;
    }
    for (let r = block.firstRow; r < Math.min(sheet.rows.length, block.lastRow + 4); r += 1) {
      const row = sheet.rows[r];
      const label = textOf(row[labelCol]);
      const code = codeCol === null ? null : codeOf(row[codeCol]);
      if (code) section = POSTE_BY_CODE[code].section;
      const where = `${sheets.length > 1 ? `feuille « ${sheet.name} », ` : ""}ligne ${r + 1}`;
      const line: SourceLine = { where, section, code, label, amounts: {} };
      cols.forEach((column, i) => {
        const raw = row[column.index];
        if (raw === null || raw === undefined || typeof raw === "boolean" || typeof raw === "object") return;
        const parsed = parseAmount(raw);
        if (!parsed.ok) {
          if (label && (code || matchLine(label, null, section).code)) notes.push(`${where} (« ${label} ») : « ${textOf(raw).slice(0, 30)} » n'est pas un montant lisible ; le poste est laissé vide.`);
          return;
        }
        if (parsed.value === null) return;
        amounts += 1;
        if (parsed.ambiguous) ambiguous += 1;
        // Plusieurs colonnes pour le même exercice dans une zone : la première lue est conservée.
        line.amounts[keys[i]] ??= { value: parsed.value, ...(parsed.ambiguous ? { doubt: AMBIGUOUS } : {}) };
      });
      const hasAmounts = Object.keys(line.amounts).length > 0;
      if (!hasAmounts && label) section = sectionOfTitle(label) ?? section;
      if (hasAmounts && (label || code)) lines.push({ ...line, section });
    }
  });
  // Tout le fichier écrit « 1.234 » pour mille : une seule remarque, pas un doute par cellule.
  if (ambiguous > amounts / 2) {
    for (const l of lines) for (const a of Object.values(l.amounts)) if (a.doubt === AMBIGUOUS) delete a.doubt;
    notes.push("Les montants écrits « 1.234 » ou « 1,234 » ont été lus comme des milliers (1 234). Vérifiez-en quelques-uns.");
  }

  const headings = read.flatMap(({ block }) => block.sheet.rows.slice(0, block.firstRow).flatMap((row) => row.map(textOf))).concat(sheets.filter((s) => !read.some((b) => b.block.sheet === s)).flatMap((s) => s.rows.slice(0, 40).flatMap((row) => row.map(textOf))));
  const unit = onlyOne(headings.map(unitOf));
  const currency = onlyOne(headings.map((t) => (t.length <= 80 ? detectCurrency(t) : null)));
  return {
    ok: true,
    source: resolveRelativeColumns({ columns: [...columns.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)), lines, notes: [...new Set(notes)], unit, currency, company: companyOf(sheets) }),
  };
}

/** Unité annoncée par un titre ; un texte qui cite plusieurs unités (mode d'emploi) ne compte pas. */
function unitOf(text: string): AmountUnit | null {
  const t = fold(text);
  if (t.length > 80 || [/\bunites?\b/, /\bmilliers?\b/, /\bmillions?\b/].filter((r) => r.test(t)).length > 1) return null;
  return detectUnit(text) ?? (/^(en )?unites?$/.test(t) ? 1 : null);
}

const onlyOne = <T>(found: Array<T | null>): T | null => {
  const distinct = new Set(found.filter((v): v is T => v !== null));
  return distinct.size === 1 ? [...distinct][0] : null;
};

function companyOf(sheets: TableSheet[]): string | null {
  for (const sheet of sheets) {
    for (const row of sheet.rows.slice(0, 15)) {
      for (let c = 0; c < row.length; c += 1) {
        const m = /^(?:d[ée]nomination(?: sociale)?|d[ée]signation(?: de l'?entit[ée]| entit[ée])?|raison sociale|entreprise|soci[ée]t[ée])(?:[^:]{0,30})?\s*(?::\s*(.*))?$/i.exec(textOf(row[c]).replace(/’/g, "'"));
        if (!m) continue;
        const name = (m[1] || textOf(row.slice(c + 1).find((v) => textOf(v)))).trim();
        if (name.length >= 2 && name.length <= 200) return name;
      }
    }
  }
  return null;
}

/** « N » et « N-1 » sans date : rattachés à l'année la plus récente lue ailleurs dans le document (et signalé). */
export function resolveRelativeColumns(source: StatementSource): StatementSource {
  const known = source.columns.flatMap((c) => (c.year !== null ? [c.year] : []));
  if (!known.length || !source.columns.some((c) => c.year === null && /^N-\d$/.test(c.key))) return source;
  const latest = Math.max(...known);
  const rename = new Map<string, string>();
  const columns = new Map<string, SourceColumn>();
  for (const c of source.columns) {
    const relative = c.year === null ? /^N-(\d)$/.exec(c.key) : null;
    const year = relative ? latest - Number(relative[1]) : c.year;
    const key = relative ? String(year) : c.key;
    rename.set(c.key, key);
    if (!columns.has(key)) columns.set(key, { ...c, key, year });
  }
  const lines = source.lines.map((l) => {
    const amounts: SourceLine["amounts"] = {};
    for (const [k, a] of Object.entries(l.amounts)) amounts[rename.get(k) ?? k] ??= a;
    return { ...l, amounts };
  });
  return { ...source, columns: [...columns.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)), lines, notes: [...source.notes, `L'exercice « N » a été compris comme ${latest}, l'année la plus récente écrite dans le document.`] };
}
