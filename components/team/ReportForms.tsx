"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

const ACTIVITIES = [
  ["newContacts", "Nouveaux contacts"],
  ["followups", "Follow-ups"],
  ["calls", "Appels"],
  ["visits", "Visites"],
  ["contents", "Contenus"],
  ["tests", "Tests"],
] as const;

const RESULTS = [
  ["leads", "Leads"],
  ["meetings", "Rendez-vous"],
  ["payments", "Paiements"],
  ["outputs", "Outputs"],
  ["bugsResolved", "Bugs résolus"],
  ["partnerships", "Partenariats"],
] as const;

export type DailyReportValues = {
  yesterdayResult: string | null;
  todayPriority: string | null;
  activities: Record<string, number | string | null>;
  results: Record<string, number | string | null>;
  blocker: string | null;
  tomorrowPriority: string | null;
};

function NumberGrid({ prefix, items, values }: { prefix: string; items: readonly (readonly [string, string])[]; values: Record<string, number | string | null> }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map(([key, label]) => (
        <label key={key} className="block min-w-0">
          <span className="mb-1 block truncate text-xs font-medium text-slate-600">{label}</span>
          <input
            name={`${prefix}.${key}`}
            type="number"
            min={0}
            max={100000}
            inputMode="numeric"
            defaultValue={typeof values[key] === "number" ? (values[key] as number) : 0}
            className={inputClass}
          />
        </label>
      ))}
    </div>
  );
}

/** Daily report : formulaire court, remplissable en moins d'une minute au téléphone. */
export function DailyReportForm({ date, initial }: { date: string; initial: DailyReportValues | null }) {
  const { run, error, pending } = useTeamAction();
  const [saved, setSaved] = useState(false);
  const values = initial ?? { yesterdayResult: null, todayPriority: null, activities: {}, results: {}, blocker: null, tomorrowPriority: null };

  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const text = (name: string) => (data.get(name) ? String(data.get(name)) : null);
        const numbers = (prefix: string, items: readonly (readonly [string, string])[]) =>
          Object.fromEntries(items.map(([key]) => [key, Math.max(0, Math.floor(Number(data.get(`${prefix}.${key}`) || 0)))]));
        const ok = await run("/api/team/reports/daily", "POST", {
          date,
          yesterdayResult: text("yesterdayResult"),
          todayPriority: text("todayPriority"),
          activities: { ...numbers("activities", ACTIVITIES), other: text("activities.other") },
          results: { ...numbers("results", RESULTS), other: text("results.other") },
          blocker: text("blocker"),
          tomorrowPriority: text("tomorrowPriority"),
        });
        setSaved(!!ok);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Hier — principal résultat">
          <input name="yesterdayResult" defaultValue={values.yesterdayResult ?? ""} maxLength={1000} className={inputClass} />
        </Field>
        <Field label="Aujourd'hui — priorité">
          <input name="todayPriority" defaultValue={values.todayPriority ?? ""} maxLength={1000} className={inputClass} />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-700">Activités</legend>
        <NumberGrid prefix="activities" items={ACTIVITIES} values={values.activities} />
        <input
          name="activities.other"
          aria-label="Autres activités"
          defaultValue={typeof values.activities.other === "string" ? values.activities.other : ""}
          maxLength={300}
          placeholder="Autres activités"
          className={`${inputClass} mt-2`}
        />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-700">Résultats</legend>
        <NumberGrid prefix="results" items={RESULTS} values={values.results} />
        <input
          name="results.other"
          aria-label="Autres résultats"
          defaultValue={typeof values.results.other === "string" ? values.results.other : ""}
          maxLength={300}
          placeholder="Autre résultat"
          className={`${inputClass} mt-2`}
        />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Blocage">
          <input name="blocker" defaultValue={values.blocker ?? ""} maxLength={1000} className={inputClass} placeholder="Aucun" />
        </Field>
        <Field label="Priorité de demain">
          <input name="tomorrowPriority" defaultValue={values.tomorrowPriority ?? ""} maxLength={1000} className={inputClass} />
        </Field>
      </div>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        {initial ? "Mettre à jour" : "Envoyer mon daily report"}
      </button>
      {saved && !error ? <p className="text-sm text-emerald-700">Rapport enregistré.</p> : null}
      <ErrorText error={error} />
    </form>
  );
}

export type ReviewLineValue = { label: string; target: number; actual: number; comment: string | null; nextAction: string | null };

/** Revue hebdomadaire : TARGET / ACTUAL / VARIANCE / COMMENT / NEXT ACTION. */
export function WeeklyReviewForm({
  weekKey,
  scope,
  initialLines,
  initial,
}: {
  weekKey: string;
  scope: { kind: "member" } | { kind: "team"; teamId: string } | { kind: "company" };
  initialLines: ReviewLineValue[];
  initial: { wins: string | null; blockers: string | null; learning: string | null; nextWeek: string | null } | null;
}) {
  const { run, error, pending } = useTeamAction();
  const [lines, setLines] = useState<ReviewLineValue[]>(initialLines);
  const [saved, setSaved] = useState(false);
  const update = (index: number, patch: Partial<ReviewLineValue>) =>
    setLines((all) => all.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const text = (name: string) => (data.get(name) ? String(data.get(name)) : null);
        const ok = await run("/api/team/reports/weekly", "POST", {
          scope,
          weekKey,
          lines: lines.filter((line) => line.label.trim()),
          wins: text("wins"),
          blockers: text("blockers"),
          learning: text("learning"),
          nextWeek: text("nextWeek"),
        });
        setSaved(!!ok);
      }}
    >
      <div className="space-y-3">
        {lines.map((line, index) => {
          const variance = line.actual - line.target;
          return (
            <div key={index} className="rounded-xl bg-slate-50 p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_auto_auto] sm:items-end">
                <label className="col-span-2 block sm:col-span-1">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Indicateur</span>
                  <input value={line.label} onChange={(event) => update(index, { label: event.target.value })} maxLength={120} className={inputClass} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Cible</span>
                  <input type="number" min={0} step="any" inputMode="decimal" value={line.target} onChange={(event) => update(index, { target: Math.max(0, Number(event.target.value) || 0) })} className={inputClass} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Réalisé</span>
                  <input type="number" min={0} step="any" inputMode="decimal" value={line.actual} onChange={(event) => update(index, { actual: Math.max(0, Number(event.target.value) || 0) })} className={inputClass} />
                </label>
                <p className={`self-center text-sm font-bold tabular-nums ${variance < 0 ? "text-red-600" : "text-emerald-700"}`} aria-label="Écart">
                  {variance > 0 ? "+" : ""}
                  {variance}
                </p>
                <button type="button" className={buttonClass.ghost} aria-label="Retirer la ligne" onClick={() => setLines((all) => all.filter((_, i) => i !== index))}>
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input placeholder="Commentaire (ex. 2 jours consacrés à la Masterclass)" aria-label="Commentaire" value={line.comment ?? ""} onChange={(event) => update(index, { comment: event.target.value || null })} maxLength={500} className={inputClass} />
                <input placeholder="Action suivante" aria-label="Action suivante" value={line.nextAction ?? ""} onChange={(event) => update(index, { nextAction: event.target.value || null })} maxLength={500} className={inputClass} />
              </div>
            </div>
          );
        })}
        <button type="button" className={buttonClass.ghost} onClick={() => setLines((all) => [...all, { label: "", target: 0, actual: 0, comment: null, nextAction: null }])}>
          <Plus size={16} /> Ajouter une ligne
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Wins">
          <textarea name="wins" rows={2} defaultValue={initial?.wins ?? ""} className={`${inputClass} py-2`} />
        </Field>
        <Field label="Blocages">
          <textarea name="blockers" rows={2} defaultValue={initial?.blockers ?? ""} className={`${inputClass} py-2`} />
        </Field>
        <Field label="Apprentissages">
          <textarea name="learning" rows={2} defaultValue={initial?.learning ?? ""} className={`${inputClass} py-2`} />
        </Field>
        <Field label="Semaine prochaine">
          <textarea name="nextWeek" rows={2} defaultValue={initial?.nextWeek ?? ""} className={`${inputClass} py-2`} />
        </Field>
      </div>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        {initial ? "Mettre à jour la revue" : "Soumettre la revue"}
      </button>
      {saved && !error ? <p className="text-sm text-emerald-700">Revue enregistrée.</p> : null}
      <ErrorText error={error} />
    </form>
  );
}

export function MonthlyReviewForm({
  monthKey,
  scope,
  initial,
}: {
  monthKey: string;
  scope: { kind: "member" } | { kind: "team"; teamId: string } | { kind: "company" };
  initial: { whatWorked: string; whatFailed: string; learned: string; changesNext: string } | null;
}) {
  const { run, error, pending } = useTeamAction();
  const [saved, setSaved] = useState(false);
  const fields = [
    ["whatWorked", "Ce qui a marché"],
    ["whatFailed", "Ce qui a échoué"],
    ["learned", "Ce que nous avons appris"],
    ["changesNext", "Ce qui change le mois prochain"],
  ] as const;
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const ok = await run("/api/team/reports/monthly", "POST", {
          scope,
          monthKey,
          ...Object.fromEntries(fields.map(([key]) => [key, String(data.get(key) ?? "")])),
        });
        setSaved(!!ok);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label]) => (
          <Field key={key} label={label}>
            <textarea name={key} required rows={3} maxLength={5000} defaultValue={initial?.[key] ?? ""} className={`${inputClass} py-2`} />
          </Field>
        ))}
      </div>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        {initial ? "Mettre à jour" : "Soumettre la revue mensuelle"}
      </button>
      {saved && !error ? <p className="text-sm text-emerald-700">Revue enregistrée.</p> : null}
      <ErrorText error={error} />
    </form>
  );
}
