/**
 * Dates & périodes du Team OS.
 *
 * Toutes les périodes (jour, semaine ISO, mois, trimestre, année) sont calculées
 * dans le fuseau horaire de l'organisation, puis manipulées sous forme de clés
 * texte stables ("2026-10-07", "2026-W41", "2026-10", "2026-Q4", "2026").
 *
 * Les colonnes Postgres `date` sont stockées comme minuit UTC de la clé du jour,
 * ce qui les rend indépendantes du fuseau du serveur.
 */

export const DEFAULT_TIMEZONE = "Africa/Lubumbashi";

const DAY_MS = 86_400_000;

export type PeriodUnit = "DAY" | "WEEK" | "MONTH" | "QUARTER" | "YEAR";

export type DayRange = {
  /** Premier jour inclus (YYYY-MM-DD). */
  start: string;
  /** Dernier jour inclus (YYYY-MM-DD). */
  end: string;
};

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function isDayKey(value: string): boolean {
  if (!DAY_KEY_PATTERN.test(value)) return false;
  const date = dayKeyToDate(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Jour calendaire (YYYY-MM-DD) d'un instant dans le fuseau donné. */
export function dayKey(instant: Date, timezone: string = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Minuit UTC de la clé de jour — représentation des colonnes `@db.Date`. */
export function dayKeyToDate(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Clé de jour d'une colonne `@db.Date`. */
export function dateToDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(key: string, days: number): string {
  return dateToDayKey(new Date(dayKeyToDate(key).getTime() + days * DAY_MS));
}

/** Nombre de jours entiers entre deux clés (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((dayKeyToDate(b).getTime() - dayKeyToDate(a).getTime()) / DAY_MS);
}

/** 1 = lundi … 7 = dimanche (ISO). */
export function isoWeekday(key: string): number {
  const day = dayKeyToDate(key).getUTCDay();
  return day === 0 ? 7 : day;
}

export function isoWeekKey(key: string): string {
  const date = dayKeyToDate(key);
  // Le jeudi de la semaine ISO détermine l'année de la semaine.
  const thursday = new Date(date.getTime() + (4 - isoWeekday(key)) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export function monthKey(key: string): string {
  return key.slice(0, 7);
}

export function quarterKey(key: string): string {
  const month = Number(key.slice(5, 7));
  return `${key.slice(0, 4)}-Q${Math.ceil(month / 3)}`;
}

export function weekRange(key: string): DayRange {
  const start = addDays(key, 1 - isoWeekday(key));
  return { start, end: addDays(start, 6) };
}

/** Plage de jours d'une semaine ISO "YYYY-Www". */
export function weekKeyRange(weekKey: string): DayRange {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!match) throw new Error(`Clé de semaine invalide : ${weekKey}`);
  const year = Number(match[1]);
  const week = Number(match[2]);
  // Le 4 janvier est toujours en semaine 1.
  const jan4 = dateToDayKey(new Date(Date.UTC(year, 0, 4)));
  const week1Monday = weekRange(jan4).start;
  const start = addDays(week1Monday, (week - 1) * 7);
  return { start, end: addDays(start, 6) };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthRange(key: string): DayRange {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    start: `${year}-${pad(month)}-01`,
    end: `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`,
  };
}

/** Plage de jours d'un mois "YYYY-MM". */
export function monthKeyRange(key: string): DayRange {
  if (!/^\d{4}-\d{2}$/.test(key)) throw new Error(`Clé de mois invalide : ${key}`);
  return monthRange(`${key}-01`);
}

export function quarterRange(key: string): DayRange {
  const year = Number(key.slice(0, 4));
  const quarter = Math.ceil(Number(key.slice(5, 7)) / 3);
  const firstMonth = (quarter - 1) * 3 + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    start: `${year}-${pad(firstMonth)}-01`,
    end: monthRange(`${year}-${pad(firstMonth + 2)}-01`).end,
  };
}

export function yearRange(key: string): DayRange {
  const year = key.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

export function periodRange(unit: PeriodUnit, key: string): DayRange {
  switch (unit) {
    case "DAY":
      return { start: key, end: key };
    case "WEEK":
      return weekRange(key);
    case "MONTH":
      return monthRange(key);
    case "QUARTER":
      return quarterRange(key);
    case "YEAR":
      return yearRange(key);
  }
}

/** Décalage (ms) du fuseau par rapport à UTC à un instant donné. */
export function timezoneOffsetMs(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);

  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));

  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Instant UTC correspondant à minuit (heure locale de l'organisation) du jour donné. */
export function zonedStartOfDay(key: string, timezone: string = DEFAULT_TIMEZONE): Date {
  const utcMidnight = dayKeyToDate(key).getTime();
  // Deux passes pour gérer correctement les changements d'heure.
  let instant = utcMidnight - timezoneOffsetMs(new Date(utcMidnight), timezone);
  instant = utcMidnight - timezoneOffsetMs(new Date(instant), timezone);
  return new Date(instant);
}

/** Clé et plage de jours de la période courante d'une récurrence. */
export function recurrencePeriod(
  recurrence: "DAILY" | "WEEKLY" | "MONTHLY",
  today: string,
): { periodKey: string; range: DayRange } {
  switch (recurrence) {
    case "DAILY":
      return { periodKey: today, range: { start: today, end: today } };
    case "WEEKLY":
      return { periodKey: isoWeekKey(today), range: weekRange(today) };
    case "MONTHLY":
      return { periodKey: monthKey(today), range: monthRange(today) };
  }
}

/** Échéance d'une période : début (heure locale) du jour suivant la fin de période. */
export function periodDueAt(range: DayRange, timezone: string = DEFAULT_TIMEZONE): Date {
  return zonedStartOfDay(addDays(range.end, 1), timezone);
}

/** Fraction écoulée (0..1) d'une plage de jours à un instant, en jours d'organisation. */
export function elapsedFraction(range: DayRange, today: string): number {
  const total = daysBetween(range.start, range.end) + 1;
  if (total <= 0) return 1;
  const elapsed = daysBetween(range.start, today) + 1;
  return Math.min(1, Math.max(0, elapsed / total));
}

export function formatDayKeyFr(key: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dayKeyToDate(key));
}

/**
 * Date courte. `timezone` = "UTC" pour les colonnes `@db.Date` ; fuseau de l'organisation pour les instants.
 */
export function formatShortDateFr(date: Date | string | null | undefined, timezone = "UTC"): string {
  if (!date) return "—";
  const value = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: timezone }).format(value);
}

/** Âge lisible : « 3 j », « 5 h », « 12 min ». */
export function formatAge(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} j`;
}
