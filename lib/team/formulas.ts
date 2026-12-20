/**
 * Formules du Team OS — fonctions pures, déterministes et testées.
 *
 * Règle : aucune formule ne renvoie NaN ni Infinity. Une mesure sans
 * dénominateur renvoie `null` (affiché « — »), jamais 0 % ni 100 %.
 */

export type Band = "GREEN" | "YELLOW" | "RED" | "NONE";

export type Health = "ON_TRACK" | "AT_RISK" | "OFF_TRACK" | "DONE" | "NONE";

export const BAND_THRESHOLDS = { green: 90, yellow: 75 } as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function clampPercent(value: number): number {
  if (!isFiniteNumber(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/** Pourcentage arrondi (0..100) ou null si le dénominateur est nul/invalide. */
export function safeRate(numerator: number, denominator: number): number | null {
  if (!isFiniteNumber(numerator) || !isFiniteNumber(denominator) || denominator <= 0) {
    return null;
  }
  return Math.round(clampPercent((Math.max(0, numerator) / denominator) * 100));
}

/** Execution Rate = completed_required_tasks / required_tasks */
export function executionRate(completedRequired: number, required: number): number | null {
  return safeRate(completedRequired, required);
}

/** Output Rate = completed_expected_outputs / expected_outputs */
export function outputRate(achievedOutputs: number, expectedOutputs: number): number | null {
  return safeRate(achievedOutputs, expectedOutputs);
}

/** Outcome Rate = achieved_outcomes / expected_outcomes */
export function outcomeRate(achievedOutcomes: number, expectedOutcomes: number): number | null {
  return safeRate(achievedOutcomes, expectedOutcomes);
}

export function scoreBand(rate: number | null): Band {
  if (rate === null || !isFiniteNumber(rate)) return "NONE";
  if (rate >= BAND_THRESHOLDS.green) return "GREEN";
  if (rate >= BAND_THRESHOLDS.yellow) return "YELLOW";
  return "RED";
}

export type ScorecardCounts = {
  required: number;
  requiredCompleted: number;
  expectedOutputs: number;
  outputsAchieved: number;
  expectedOutcomes: number;
  outcomesAchieved: number;
};

export type ScoreLine = { rate: number | null; band: Band; numerator: number; denominator: number };

export type Scorecard = { execution: ScoreLine; output: ScoreLine; outcome: ScoreLine };

/**
 * Scorecard EXECUTION / OUTPUT / OUTCOME.
 * Aide au pilotage et à la conversation uniquement — aucune décision RH automatique.
 */
export function scorecard(counts: ScorecardCounts): Scorecard {
  const line = (numerator: number, denominator: number): ScoreLine => {
    const rate = safeRate(numerator, denominator);
    return { rate, band: scoreBand(rate), numerator, denominator };
  };
  return {
    execution: line(counts.requiredCompleted, counts.required),
    output: line(counts.outputsAchieved, counts.expectedOutputs),
    outcome: line(counts.outcomesAchieved, counts.expectedOutcomes),
  };
}

/**
 * Progression d'un objectif (0..100) ou null si non mesurable.
 * AT_MOST (ex. « 0 incident critique ») : 100 tant que la valeur reste sous le plafond.
 */
export function goalProgress(
  current: number,
  target: number,
  direction: "AT_LEAST" | "AT_MOST" = "AT_LEAST",
): number | null {
  if (!isFiniteNumber(current) || !isFiniteNumber(target) || target < 0) return null;
  if (direction === "AT_MOST") return current <= target ? 100 : 0;
  if (target === 0) return null;
  return Math.round(clampPercent((Math.max(0, current) / target) * 100));
}

/**
 * Santé d'un objectif par rapport au rythme linéaire attendu.
 * `elapsed` = fraction écoulée de la période (0..1).
 */
export function goalHealth(input: {
  progress: number | null;
  elapsed: number;
  status?: string;
  direction?: "AT_LEAST" | "AT_MOST";
}): Health {
  const { progress, status } = input;
  const elapsed = isFiniteNumber(input.elapsed) ? Math.min(1, Math.max(0, input.elapsed)) : 0;

  if (status === "COMPLETED") return "DONE";
  if (status === "CANCELLED") return "NONE";
  if (progress === null) return "NONE";

  if (input.direction === "AT_MOST") {
    if (progress < 100) return "OFF_TRACK";
    return elapsed >= 1 ? "DONE" : "ON_TRACK";
  }

  if (progress >= 100) return "DONE";
  // Trop tôt dans la période pour juger.
  if (elapsed < 0.1) return "ON_TRACK";

  const ratio = progress / (elapsed * 100);
  if (ratio >= 0.9) return "ON_TRACK";
  if (ratio >= 0.7) return "AT_RISK";
  return "OFF_TRACK";
}

export function variance(target: number, actual: number): number {
  if (!isFiniteNumber(target) || !isFiniteNumber(actual)) return 0;
  return actual - target;
}

export type TaskStatusValue = "TODO" | "IN_PROGRESS" | "BLOCKED" | "COMPLETED" | "CANCELLED";

/**
 * Statut d'une tâche compteur après mise à jour de sa progression.
 * Un compteur atteint passe en COMPLETED ; un statut BLOCKED/CANCELLED est conservé.
 */
export function counterStatus(progress: number, target: number, current: TaskStatusValue): TaskStatusValue {
  if (current === "CANCELLED" || current === "BLOCKED") return current;
  if (progress >= Math.max(1, target)) return "COMPLETED";
  if (progress > 0) return "IN_PROGRESS";
  return "TODO";
}

/**
 * Progression d'une mission : valeur cible si définie, sinon taux de tâches terminées.
 */
export function missionProgress(input: {
  targetValue: number | null;
  currentValue: number;
  tasksTotal: number;
  tasksCompleted: number;
  status?: string;
}): number | null {
  if (input.status === "COMPLETED") return 100;
  if (input.targetValue !== null && input.targetValue > 0) {
    return goalProgress(input.currentValue, input.targetValue);
  }
  return safeRate(input.tasksCompleted, input.tasksTotal);
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value} %`;
}

export function formatNumber(value: number | null | undefined, unit?: string | null): string {
  if (value === null || value === undefined || !isFiniteNumber(value)) return "—";
  if (unit === "USD") {
    // Montants : toujours au centime près (jamais arrondis au dixième).
    const amount = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
    return `${amount} $`;
  }
  const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value);
  if (!unit) return formatted;
  if (unit === "%") return `${formatted} %`;
  return `${formatted} ${unit}`;
}
