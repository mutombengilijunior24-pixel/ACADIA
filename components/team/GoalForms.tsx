"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { GOAL_PERIOD_LABELS, GOAL_SCOPE_LABELS, ROLE_LABELS } from "./labels";
import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

type Option = { id: string; name: string };

export function CreateGoalForm({
  scopes,
  teams,
  members,
  kpis,
  parents,
  defaultStart,
  defaultEnd,
}: {
  scopes: string[];
  teams: Option[];
  members: Option[];
  kpis: { key: string; name: string }[];
  parents: { id: string; title: string }[];
  defaultStart: string;
  defaultEnd: string;
}) {
  const { run, error, pending } = useTeamAction();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState(scopes[0]);

  if (!open) {
    return (
      <button type="button" className={buttonClass.primary} onClick={() => setOpen(true)}>
        <Plus size={16} /> Nouvel objectif
      </button>
    );
  }

  return (
    <form
      className="mb-6 w-full space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const value = (name: string) => (data.get(name) ? String(data.get(name)) : null);
        const ok = await run("/api/team/goals", "POST", {
          title: value("title"),
          description: value("description"),
          scope,
          period: value("period"),
          startDate: value("startDate"),
          endDate: value("endDate"),
          target: Number(value("target") ?? 0),
          metricKey: value("metricKey"),
          unit: value("unit"),
          direction: value("direction") ?? "AT_LEAST",
          teamId: scope === "TEAM" ? value("teamId") : null,
          ownerId: scope === "INDIVIDUAL" ? value("ownerId") : null,
          role: scope === "ROLE" ? value("role") : null,
          segment: scope === "CAMPAIGN" ? value("segment") : null,
          parentId: value("parentId"),
        });
        if (ok) setOpen(false);
      }}
    >
      <Field label="Objectif">
        <input name="title" required maxLength={200} className={inputClass} placeholder="1 000 utilisateurs payants" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Niveau">
          <select className={inputClass} value={scope} onChange={(event) => setScope(event.target.value)}>
            {scopes.map((value) => (
              <option key={value} value={value}>
                {GOAL_SCOPE_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Période">
          <select name="period" className={inputClass} defaultValue="MONTH">
            {Object.entries(GOAL_PERIOD_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {scope === "TEAM" ? (
          <Field label="Équipe">
            <select name="teamId" required className={inputClass}>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {scope === "INDIVIDUAL" ? (
          <Field label="Personne">
            <select name="ownerId" className={inputClass}>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {scope === "ROLE" ? (
          <Field label="Rôle">
            <select name="role" className={inputClass}>
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {scope === "CAMPAIGN" ? (
          <Field label="Segment (ex. UNILU)">
            <input name="segment" required maxLength={64} className={inputClass} />
          </Field>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Début">
          <input name="startDate" type="date" required defaultValue={defaultStart} className={inputClass} />
        </Field>
        <Field label="Fin">
          <input name="endDate" type="date" required defaultValue={defaultEnd} className={inputClass} />
        </Field>
        <Field label="Cible">
          <input name="target" type="number" min={0} step="any" required className={inputClass} inputMode="decimal" />
        </Field>
        <Field label="Sens">
          <select name="direction" className={inputClass} defaultValue="AT_LEAST">
            <option value="AT_LEAST">Au moins</option>
            <option value="AT_MOST">Au plus (ex. 0 incident)</option>
          </select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="KPI mesuré" hint="Sans KPI, la valeur est mise à jour à la main.">
          <select name="metricKey" className={inputClass} defaultValue="">
            <option value="">Saisie manuelle</option>
            {kpis.map((kpi) => (
              <option key={kpi.key} value={kpi.key}>
                {kpi.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Unité">
          <input name="unit" maxLength={16} className={inputClass} placeholder="USD, %, …" />
        </Field>
        <Field label="Décline l'objectif">
          <select name="parentId" className={inputClass} defaultValue="">
            <option value="">—</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description">
        <textarea name="description" rows={2} maxLength={5000} className={`${inputClass} py-2`} />
      </Field>
      <div className="flex gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          Créer
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function GoalQuickUpdate({
  goalId,
  measured,
  current,
  status,
}: {
  goalId: string;
  measured: boolean;
  current: number;
  status: string;
}) {
  const { run, error, pending } = useTeamAction();
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-end gap-2">
        {!measured ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = Number(new FormData(event.currentTarget).get("current"));
              run(`/api/team/goals/${goalId}`, "PATCH", { current: value });
            }}
          >
            <Field label="Valeur actuelle">
              <input name="current" type="number" min={0} step="any" defaultValue={current} className={`${inputClass} w-32`} inputMode="decimal" />
            </Field>
            <button type="submit" className={buttonClass.secondary} disabled={pending}>
              Mettre à jour
            </button>
          </form>
        ) : null}
        <select
          aria-label="Statut de l'objectif"
          className={`${inputClass} w-auto`}
          value={status}
          disabled={pending}
          onChange={(event) => run(`/api/team/goals/${goalId}`, "PATCH", { status: event.target.value })}
        >
          <option value="ACTIVE">Actif</option>
          <option value="AT_RISK">À risque</option>
          <option value="COMPLETED">Clôturé</option>
          <option value="CANCELLED">Annulé</option>
        </select>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
