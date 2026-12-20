"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { MISSION_STATUS_LABELS } from "./labels";
import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

type Person = { id: string; name: string };

export function CreateMissionForm({
  people,
  goals,
  kpis,
  selfId,
}: {
  people: Person[];
  goals: { id: string; title: string }[];
  kpis: { key: string; name: string }[];
  selfId: string;
}) {
  const { run, error, pending } = useTeamAction();
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<{ memberId: string; contribution: string }[]>([]);

  if (!open) {
    return (
      <button type="button" className={buttonClass.primary} onClick={() => setOpen(true)}>
        <Plus size={16} /> Nouvelle mission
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
        const target = value("targetValue");
        const ok = await run("/api/team/missions", "POST", {
          title: value("title"),
          objective: value("objective"),
          description: value("description"),
          ownerId: value("ownerId") ?? undefined,
          goalId: value("goalId"),
          startDate: value("startDate"),
          deadline: value("deadline"),
          metricKey: value("metricKey"),
          targetValue: target ? Number(target) : null,
          status: value("status") ?? "PLANNED",
          members: members.filter((member) => member.memberId),
          milestones: (value("milestones") ?? "")
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
        });
        if (ok) {
          setOpen(false);
          setMembers([]);
        }
      }}
    >
      <Field label="Mission">
        <input name="title" required maxLength={200} className={inputClass} placeholder="Lancement Questionnaire" />
      </Field>
      <Field label="Objectif de la mission">
        <input name="objective" required maxLength={1000} className={inputClass} placeholder="100 utilisateurs créent leur premier questionnaire" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Responsable">
          <select name="ownerId" className={inputClass} defaultValue={selfId}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.id === selfId ? "Moi" : person.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Début">
          <input name="startDate" type="date" className={inputClass} />
        </Field>
        <Field label="Échéance">
          <input name="deadline" type="date" className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Cible chiffrée">
          <input name="targetValue" type="number" min={0} step="any" className={inputClass} placeholder="100" inputMode="decimal" />
        </Field>
        <Field label="KPI mesuré">
          <select name="metricKey" className={inputClass} defaultValue="">
            <option value="">Saisie manuelle</option>
            {kpis.map((kpi) => (
              <option key={kpi.key} value={kpi.key}>
                {kpi.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Objectif lié">
          <select name="goalId" className={inputClass} defaultValue="">
            <option value="">—</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Statut">
          <select name="status" className={inputClass} defaultValue="ACTIVE">
            <option value="PLANNED">Planifiée</option>
            <option value="ACTIVE">Active</option>
          </select>
        </Field>
      </div>

      <fieldset className="space-y-2 rounded-xl bg-slate-50 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Contributeurs</legend>
        {members.map((member, index) => (
          <div key={index} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <select
              aria-label="Contributeur"
              className={inputClass}
              value={member.memberId}
              onChange={(event) =>
                setMembers((all) => all.map((entry, i) => (i === index ? { ...entry, memberId: event.target.value } : entry)))
              }
            >
              <option value="">Choisir…</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Contribution attendue"
              className={inputClass}
              placeholder="10 vidéos, 20 clips, 5 créateurs"
              value={member.contribution}
              onChange={(event) =>
                setMembers((all) => all.map((entry, i) => (i === index ? { ...entry, contribution: event.target.value } : entry)))
              }
            />
            <button
              type="button"
              className={buttonClass.ghost}
              aria-label="Retirer"
              onClick={() => setMembers((all) => all.filter((_, i) => i !== index))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button type="button" className={buttonClass.ghost} onClick={() => setMembers((all) => [...all, { memberId: "", contribution: "" }])}>
          <Plus size={16} /> Ajouter un contributeur
        </button>
      </fieldset>

      <Field label="Jalons (un par ligne)">
        <textarea name="milestones" rows={3} className={`${inputClass} py-2`} placeholder={"Landing en ligne\nTracking validé"} />
      </Field>
      <Field label="Description">
        <textarea name="description" rows={2} maxLength={5000} className={`${inputClass} py-2`} />
      </Field>
      <div className="flex gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          Créer la mission
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function MissionControls({
  missionId,
  status,
  currentValue,
  measured,
  result,
}: {
  missionId: string;
  status: string;
  currentValue: number;
  measured: boolean;
  result: string | null;
}) {
  const { run, error, pending } = useTeamAction();
  const url = `/api/team/missions/${missionId}`;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Statut">
          <select
            className={inputClass}
            value={status}
            disabled={pending}
            onChange={(event) => run(url, "PATCH", { action: "update", status: event.target.value })}
          >
            {Object.entries(MISSION_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {!measured ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              run(url, "PATCH", { action: "update", currentValue: Number(new FormData(event.currentTarget).get("currentValue")) });
            }}
          >
            <Field label="Résultat chiffré actuel">
              <input name="currentValue" type="number" min={0} step="any" defaultValue={currentValue} className={inputClass} inputMode="decimal" />
            </Field>
            <button type="submit" className={buttonClass.secondary} disabled={pending}>
              OK
            </button>
          </form>
        ) : null}
      </div>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(url, "PATCH", { action: "update", result: new FormData(event.currentTarget).get("result") || null });
        }}
      >
        <Field label="Résultat / bilan">
          <textarea name="result" rows={2} defaultValue={result ?? ""} maxLength={5000} className={`${inputClass} py-2`} />
        </Field>
        <button type="submit" className={buttonClass.secondary} disabled={pending}>
          Enregistrer le résultat
        </button>
      </form>
      <ErrorText error={error} />
    </div>
  );
}

export function MilestoneToggle({ missionId, milestoneId, done, title, editable }: { missionId: string; milestoneId: string; done: boolean; title: string; editable: boolean }) {
  const { run, pending } = useTeamAction();
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="h-5 w-5"
        checked={done}
        disabled={!editable || pending}
        onChange={(event) => run(`/api/team/missions/${missionId}`, "PATCH", { action: "toggleMilestone", milestoneId, done: event.target.checked })}
      />
      <span className={done ? "text-slate-400 line-through" : "text-slate-800"}>{title}</span>
    </label>
  );
}

export function AddMissionMember({ missionId, people }: { missionId: string; people: Person[] }) {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        run(`/api/team/missions/${missionId}`, "PATCH", {
          action: "addMember",
          memberId: data.get("memberId"),
          contribution: data.get("contribution") || null,
        });
      }}
    >
      <select name="memberId" required aria-label="Contributeur" className={inputClass} defaultValue="">
        <option value="" disabled>
          Ajouter…
        </option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      <input name="contribution" aria-label="Contribution attendue" className={inputClass} placeholder="Contribution attendue" />
      <button type="submit" className={buttonClass.secondary} disabled={pending}>
        Ajouter
      </button>
      <ErrorText error={error} />
    </form>
  );
}
