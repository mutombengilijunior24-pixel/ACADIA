import type { Scorecard as ScorecardValue } from "@/lib/team/formulas";
import { formatPercent } from "@/lib/team/formulas";

import { bandTone } from "./labels";
import { Pill } from "./ui";

const LABELS = { execution: "Exécution", output: "Output", outcome: "Outcome" } as const;
const BAND_LABELS = { GREEN: "Vert", YELLOW: "Jaune", RED: "Rouge", NONE: "—" } as const;

/**
 * Scorecard EXECUTION / OUTPUT / OUTCOME.
 * Support de conversation et de pilotage — jamais une note RH automatique.
 */
export default function Scorecard({ score, compact = false }: { score: ScorecardValue; compact?: boolean }) {
  return (
    <div className={`grid grid-cols-3 gap-2 ${compact ? "" : "sm:gap-3"}`}>
      {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((key) => (
        <div key={key} className="min-w-0 rounded-xl bg-slate-50 p-2 text-center">
          <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">{LABELS[key]}</p>
          <p className={`font-bold tabular-nums text-slate-900 ${compact ? "text-base" : "text-xl"}`}>{formatPercent(score[key].rate)}</p>
          {!compact ? (
            <p className="text-[11px] text-slate-500">
              {score[key].numerator}/{score[key].denominator}
            </p>
          ) : null}
          <div className="mt-1 flex justify-center">
            <Pill tone={bandTone(score[key].band)}>{BAND_LABELS[score[key].band]}</Pill>
          </div>
        </div>
      ))}
    </div>
  );
}
