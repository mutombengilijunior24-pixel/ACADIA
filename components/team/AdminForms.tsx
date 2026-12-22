"use client";

import { useState } from "react";

import { KPI_CATEGORY_LABELS, RECURRENCE_LABELS, ROLE_LABELS } from "./labels";
import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

type Template = {
  id: string;
  role: string;
  title: string;
  frequency: string;
  target: number;
  metricKey: string | null;
  priority: string;
  required: boolean;
  evidenceRequired: boolean;
  enabled: boolean;
};

const PRIORITIES = [
  ["P1_CRITICAL", "P1"],
  ["P2_HIGH", "P2"],
  ["P3_NORMAL", "P3"],
] as const;

/** Ligne de template modifiable sans code : cible, priorité, preuve, activation. */
export function TemplateRow({ template, kpis }: { template: Template; kpis: { key: string; name: string }[] }) {
  const { run, error, pending } = useTeamAction();
  const url = `/api/team/admin/templates/${template.id}`;
  const patch = (body: Partial<Template>) => run(url, "PATCH", body);

  return (
    <li className={`rounded-xl border p-3 ${template.enabled ? "border-slate-200 bg-white" : "border-dashed border-slate-200 bg-slate-50 opacity-70"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 font-medium text-slate-900">{template.title}</p>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={template.enabled} disabled={pending} onChange={(event) => patch({ enabled: event.target.checked })} />
          Actif
        </label>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">Fréquence</span>
          <select className={inputClass} value={template.frequency} disabled={pending} onChange={(event) => patch({ frequency: event.target.value })}>
            {["DAILY", "WEEKLY", "MONTHLY"].map((value) => (
              <option key={value} value={value}>
                {RECURRENCE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <form
          className="block"
          onSubmit={(event) => {
            event.preventDefault();
            patch({ target: Math.max(1, Math.floor(Number(new FormData(event.currentTarget).get("target")) || 1)) });
          }}
        >
          <span className="mb-1 block text-xs text-slate-500">Cible</span>
          <input name="target" type="number" min={1} max={10000} defaultValue={template.target} className={inputClass} inputMode="numeric" onBlur={(event) => Number(event.target.value) !== template.target && event.currentTarget.form?.requestSubmit()} />
        </form>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">Priorité</span>
          <select className={inputClass} value={template.priority} disabled={pending} onChange={(event) => patch({ priority: event.target.value })}>
            {PRIORITIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">KPI</span>
          <select className={inputClass} value={template.metricKey ?? ""} disabled={pending} onChange={(event) => patch({ metricKey: event.target.value || null })}>
            <option value="">—</option>
            {kpis.map((kpi) => (
              <option key={kpi.key} value={kpi.key}>
                {kpi.name}
              </option>
            ))}
          </select>
        </label>
        <div className="col-span-2 flex flex-col justify-end text-sm sm:col-span-1">
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={template.required} disabled={pending} onChange={(event) => patch({ required: event.target.checked })} />
            Requise
          </label>
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={template.evidenceRequired} disabled={pending} onChange={(event) => patch({ evidenceRequired: event.target.checked })} />
            Preuve
          </label>
        </div>
      </div>
      <ErrorText error={error} />
    </li>
  );
}

export function NewTemplateForm({ kpis }: { kpis: { key: string; name: string }[] }) {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const ok = await run("/api/team/admin/templates", "POST", {
          role: data.get("role"),
          title: data.get("title"),
          frequency: data.get("frequency"),
          target: Math.max(1, Math.floor(Number(data.get("target")) || 1)),
          metricKey: data.get("metricKey") || null,
          priority: data.get("priority"),
          evidenceRequired: data.get("evidenceRequired") === "on",
        });
        if (ok) form.reset();
      }}
    >
      <Field label="Rôle">
        <select name="role" className={inputClass}>
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <div className="lg:col-span-2">
        <Field label="Tâche">
          <input name="title" required maxLength={200} className={inputClass} placeholder="Nouveaux prospects" />
        </Field>
      </div>
      <Field label="Fréquence">
        <select name="frequency" className={inputClass} defaultValue="DAILY">
          <option value="DAILY">Quotidienne</option>
          <option value="WEEKLY">Hebdomadaire</option>
          <option value="MONTHLY">Mensuelle</option>
        </select>
      </Field>
      <Field label="Cible">
        <input name="target" type="number" min={1} defaultValue={1} className={inputClass} inputMode="numeric" />
      </Field>
      <Field label="Priorité">
        <select name="priority" className={inputClass} defaultValue="P3_NORMAL">
          {PRIORITIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="KPI">
        <select name="metricKey" className={inputClass} defaultValue="">
          <option value="">—</option>
          {kpis.map((kpi) => (
            <option key={kpi.key} value={kpi.key}>
              {kpi.name}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="evidenceRequired" className="h-5 w-5" /> Preuve requise
      </label>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Ajouter le template
      </button>
      <div className="sm:col-span-2 lg:col-span-6">
        <ErrorText error={error} />
      </div>
    </form>
  );
}

export function KpiDefinitionForm() {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const ok = await run("/api/team/admin/kpis", "POST", {
          key: data.get("key"),
          name: data.get("name"),
          category: data.get("category"),
          unit: data.get("unit") || null,
          aggregation: data.get("aggregation"),
          lowerIsBetter: data.get("lowerIsBetter") === "on",
        });
        if (ok) form.reset();
      }}
    >
      <Field label="Clé" hint="ex. masterclass_attendees">
        <input name="key" required pattern="[a-z][a-z0-9_]{1,63}" className={inputClass} />
      </Field>
      <Field label="Nom">
        <input name="name" required maxLength={120} className={inputClass} />
      </Field>
      <Field label="Catégorie">
        <select name="category" className={inputClass}>
          {Object.entries(KPI_CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Agrégation">
        <select name="aggregation" className={inputClass} defaultValue="SUM">
          <option value="SUM">Somme (valeurs du jour)</option>
          <option value="LAST">Dernière valeur (taux, stock)</option>
        </select>
      </Field>
      <Field label="Unité">
        <input name="unit" maxLength={16} className={inputClass} placeholder="USD, %, ms" />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="lowerIsBetter" className="h-5 w-5" /> Plus bas = mieux
      </label>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Enregistrer le KPI
      </button>
      <div className="sm:col-span-2 lg:col-span-6">
        <ErrorText error={error} />
      </div>
    </form>
  );
}

export function NewMemberForm({ teams, roles }: { teams: { id: string; name: string }[]; roles: string[] }) {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const ok = await run("/api/team/admin/members", "POST", {
          name: data.get("name"),
          email: data.get("email"),
          role: data.get("role"),
          teamIds: data.get("teamId") ? [data.get("teamId")] : [],
        });
        if (ok) form.reset();
      }}
    >
      <Field label="Nom">
        <input name="name" required maxLength={120} className={inputClass} />
      </Field>
      <Field label="Email (connexion)">
        <input name="email" type="email" required className={inputClass} />
      </Field>
      <Field label="Rôle">
        <select name="role" className={inputClass} defaultValue="MEMBER">
          {roles.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Équipe">
        <select name="teamId" className={inputClass} defaultValue="">
          <option value="">—</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Ajouter
      </button>
      <div className="sm:col-span-2 lg:col-span-5">
        <ErrorText error={error} />
      </div>
    </form>
  );
}

export function MemberRow({
  member,
  roles,
  teams,
  editable,
}: {
  member: {
    id: string;
    name: string;
    email: string;
    role: string;
    active: boolean;
    /** Entrée avec le compte ACADIA : possible, à autoriser, aucun compte à cette adresse, ou inconnu. */
    acadia: "ok" | "needs_approval" | "none" | "unknown";
    teamAccount: boolean;
    teams: { id: string; name: string; isLead: boolean }[];
  };
  roles: string[];
  teams: { id: string; name: string }[];
  editable: boolean;
}) {
  const { run, error, pending } = useTeamAction();
  const [teamId, setTeamId] = useState("");
  const [approving, setApproving] = useState(false);
  const url = `/api/team/admin/members/${member.id}`;
  const access =
    member.acadia === "ok"
      ? "entre avec son compte ACADIA"
      : member.acadia === "needs_approval"
        ? "compte ACADIA créé après son ajout : à autoriser"
        : member.teamAccount
          ? "compte Team OS lié"
          : member.acadia === "none"
            ? "aucun compte ACADIA à cette adresse"
            : "en attente de 1re connexion";
  const membership = (body: { teamId: string; isLead?: boolean; remove?: boolean }) =>
    run("/api/team/admin/memberships", "POST", { memberId: member.id, ...body });

  return (
    <li className={`rounded-xl border border-slate-200 p-3 ${member.active ? "bg-white" : "bg-slate-50 opacity-70"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{member.name}</p>
          <p className="truncate text-xs text-slate-500">
            {member.email} · <span className={member.acadia === "ok" || member.teamAccount ? "text-emerald-700" : "text-amber-700"}>{access}</span>
          </p>
        </div>
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={`Rôle de ${member.name}`} className={`${inputClass} w-auto`} value={member.role} disabled={pending} onChange={(event) => run(url, "PATCH", { role: event.target.value })}>
              {[...new Set([...roles, member.role])].map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            <button type="button" className={member.active ? buttonClass.danger : buttonClass.secondary} disabled={pending} onClick={() => run(url, "PATCH", { active: !member.active })}>
              {member.active ? "Désactiver" : "Réactiver"}
            </button>
          </div>
        ) : (
          <span className="text-sm text-slate-500">{ROLE_LABELS[member.role]}</span>
        )}
      </div>
      {editable && member.active && member.acadia === "needs_approval" ? (
        <div className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
          {approving ? (
            <span className="flex flex-wrap items-center gap-2">
              Vérifiez d&apos;abord avec la personne qu&apos;elle a bien créé ce compte ACADIA.
              <button type="button" className={buttonClass.primary} disabled={pending} onClick={async () => (await run(`${url}/acadia`, "POST", {})) && setApproving(false)}>
                Oui, autoriser
              </button>
              <button type="button" className={buttonClass.ghost} onClick={() => setApproving(false)}>
                Annuler
              </button>
            </span>
          ) : (
            <button type="button" className={buttonClass.secondary} onClick={() => setApproving(true)}>
              Autoriser ce compte ACADIA
            </button>
          )}
        </div>
      ) : null}
      {editable && member.active && member.acadia === "none" && !member.teamAccount ? (
        <p className="mt-2 text-xs text-slate-500">Vérifiez l&apos;adresse : elle doit être exactement celle de son compte ACADIA. Sinon, créez-lui un accès dans Supabase.</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {member.teams.map((team) => (
          <span key={team.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1">
            {team.name}
            {editable ? (
              <>
                <button type="button" className="min-h-9 min-w-9 rounded-full px-3 text-xs text-blue-700 hover:bg-white" disabled={pending} onClick={() => membership({ teamId: team.id, isLead: !team.isLead })}>
                  {team.isLead ? "lead ✓" : "lead"}
                </button>
                <button type="button" aria-label={`Retirer de ${team.name}`} className="min-h-9 min-w-9 rounded-full px-3 text-xs text-red-600 hover:bg-white" disabled={pending} onClick={() => membership({ teamId: team.id, remove: true })}>
                  ✕
                </button>
              </>
            ) : team.isLead ? (
              <span className="px-1 text-xs text-blue-700">lead</span>
            ) : null}
          </span>
        ))}
        {editable ? (
          <span className="inline-flex items-center gap-1">
            <select aria-label="Ajouter à une équipe" className={`${inputClass} min-h-9 w-auto`} value={teamId} onChange={(event) => setTeamId(event.target.value)}>
              <option value="">+ équipe</option>
              {teams
                .filter((team) => !member.teams.some((existing) => existing.id === team.id))
                .map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
            </select>
            {teamId ? (
              <button type="button" className={`${buttonClass.secondary} min-h-9`} disabled={pending} onClick={async () => (await membership({ teamId })) && setTeamId("")}>
                Ajouter
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      <ErrorText error={error} />
    </li>
  );
}

export function NewTeamForm() {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const ok = await run("/api/team/admin/teams", "POST", { name: new FormData(form).get("name") });
        if (ok) form.reset();
      }}
    >
      <Field label="Nouvelle équipe">
        <input name="name" required maxLength={80} className={inputClass} placeholder="Growth, Tech, …" />
      </Field>
      <button type="submit" className={buttonClass.secondary} disabled={pending}>
        Créer
      </button>
      <ErrorText error={error} />
    </form>
  );
}

export function SettingsForm({ timezone, weeklyReviewDay }: { timezone: string; weeklyReviewDay: number }) {
  const { run, error, pending } = useTeamAction();
  const [saved, setSaved] = useState(false);
  const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  return (
    <form
      className="grid gap-3 sm:grid-cols-3 sm:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const ok = await run("/api/team/admin/settings", "PATCH", {
          timezone: data.get("timezone"),
          weeklyReviewDay: Number(data.get("weeklyReviewDay")),
        });
        setSaved(!!ok);
      }}
    >
      <Field label="Fuseau horaire" hint="Détermine le jour des tâches quotidiennes.">
        <input name="timezone" defaultValue={timezone} required className={inputClass} />
      </Field>
      <Field label="Jour de revue hebdomadaire">
        <select name="weeklyReviewDay" defaultValue={weeklyReviewDay} className={inputClass}>
          {days.map((day, index) => (
            <option key={day} value={index + 1}>
              {day}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Enregistrer
      </button>
      {saved && !error ? <p className="text-sm text-emerald-700 sm:col-span-3">Réglages enregistrés.</p> : null}
      <div className="sm:col-span-3">
        <ErrorText error={error} />
      </div>
    </form>
  );
}
