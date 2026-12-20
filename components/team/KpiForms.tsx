"use client";

import { Trash2 } from "lucide-react";

import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

export function KpiEntryForm({
  kpis,
  today,
  segments,
}: {
  kpis: { key: string; name: string; unit: string | null }[];
  today: string;
  segments: string[];
}) {
  const { run, error, pending } = useTeamAction();
  if (kpis.length === 0) return null;
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const segment = data.get("segment") ? String(data.get("segment")) : null;
        const ok = await run("/api/team/kpis", "POST", {
          kpiKey: data.get("kpiKey"),
          date: data.get("date"),
          value: Number(data.get("value")),
          scope: segment ? "CAMPAIGN" : "COMPANY",
          segment,
        });
        if (ok) form.reset();
      }}
    >
      <Field label="KPI">
        <select name="kpiKey" required className={inputClass}>
          {kpis.map((kpi) => (
            <option key={kpi.key} value={kpi.key}>
              {kpi.name}
              {kpi.unit ? ` (${kpi.unit})` : ""}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Jour">
        <input name="date" type="date" required defaultValue={today} max={today} className={inputClass} />
      </Field>
      <Field label="Valeur du jour">
        <input name="value" type="number" required min={0} step="any" className={inputClass} inputMode="decimal" />
      </Field>
      <Field label="Campagne">
        <input name="segment" list="kpi-segments" maxLength={64} className={inputClass} placeholder="(entreprise)" />
        <datalist id="kpi-segments">
          {segments.map((segment) => (
            <option key={segment} value={segment} />
          ))}
        </datalist>
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Enregistrer
      </button>
      <div className="sm:col-span-2 lg:col-span-5">
        <ErrorText error={error} />
      </div>
    </form>
  );
}

export function DeleteKpiValueButton({ valueId }: { valueId: string }) {
  const { run, pending } = useTeamAction();
  return (
    <button
      type="button"
      className={`${buttonClass.ghost} min-h-9 px-2 text-red-600`}
      disabled={pending}
      aria-label="Supprimer cette saisie"
      onClick={() => {
        if (window.confirm("Supprimer cette saisie KPI ?")) run(`/api/team/kpis/values/${valueId}`, "DELETE");
      }}
    >
      <Trash2 size={16} />
    </button>
  );
}
