"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

type Option = { id: string; name?: string; title?: string };

/** Création rapide d'une tâche ponctuelle. Seul le titre est obligatoire. */
export default function NewTaskForm({
  assignees,
  goals,
  missions,
  selfId,
  defaultMissionId,
}: {
  assignees: Option[];
  goals: Option[];
  missions: Option[];
  selfId: string;
  defaultMissionId?: string;
}) {
  const { run, error, pending } = useTeamAction();
  const [open, setOpen] = useState(false);
  const [orphanWarning, setOrphanWarning] = useState(false);

  if (!open) {
    return (
      <button type="button" className={buttonClass.secondary} onClick={() => setOpen(true)}>
        <Plus size={16} /> Nouvelle tâche
      </button>
    );
  }

  return (
    <form
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const target = Number(data.get("target") || 1);
        const result = await run<{ orphan: boolean }>("/api/team/tasks", "POST", {
          title: data.get("title"),
          assigneeId: data.get("assigneeId") || undefined,
          priority: data.get("priority"),
          dueDate: data.get("dueDate") || null,
          goalId: data.get("goalId") || null,
          missionId: data.get("missionId") || null,
          essentialOp: data.get("essentialOp") === "on",
          target: Number.isFinite(target) && target >= 1 ? Math.floor(target) : 1,
          expectedOutput: data.get("expectedOutput") || null,
          expectedOutcome: data.get("expectedOutcome") || null,
          evidenceRequired: data.get("evidenceRequired") === "on",
        });
        if (result) {
          setOrphanWarning(result.orphan);
          form.reset();
          if (!result.orphan) setOpen(false);
        }
      }}
    >
      <Field label="Titre">
        <input name="title" required maxLength={200} className={inputClass} placeholder="Contacter 10 partenaires" autoFocus />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        {assignees.length > 1 ? (
          <Field label="Assignée à">
            <select name="assigneeId" className={inputClass} defaultValue={selfId}>
              {assignees.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.id === selfId ? "Moi" : person.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Priorité">
          <select name="priority" className={inputClass} defaultValue="P2_HIGH">
            <option value="P1_CRITICAL">P1 — Critique</option>
            <option value="P2_HIGH">P2 — Haute</option>
            <option value="P3_NORMAL">P3 — Normale</option>
          </select>
        </Field>
        <Field label="Échéance">
          <input name="dueDate" type="date" className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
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
        <Field label="Mission liée">
          <select name="missionId" className={inputClass} defaultValue={defaultMissionId ?? ""}>
            <option value="">—</option>
            {missions.map((mission) => (
              <option key={mission.id} value={mission.id}>
                {mission.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <details className="rounded-xl bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Résultat attendu, compteur, preuve</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Output attendu">
            <input name="expectedOutput" maxLength={1000} className={inputClass} placeholder="Au moins 3 réponses" />
          </Field>
          <Field label="Outcome attendu">
            <input name="expectedOutcome" maxLength={1000} className={inputClass} placeholder="2 rendez-vous" />
          </Field>
          <Field label="Cible (compteur si > 1)">
            <input name="target" type="number" min={1} max={10000} defaultValue={1} className={inputClass} inputMode="numeric" />
          </Field>
          <div className="flex flex-col justify-end gap-2 text-sm text-slate-700">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="evidenceRequired" className="h-5 w-5" /> Preuve requise
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="essentialOp" className="h-5 w-5" /> Opération essentielle
            </label>
          </div>
        </div>
      </details>
      {orphanWarning ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Tâche créée, mais sans objectif, mission ni opération essentielle. Reliez-la à une finalité ou simplifiez-la.
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          Créer
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setOpen(false)}>
          Fermer
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
