"use client";

import { AlertOctagon, Check, Link2, Minus, PenLine, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";

import { EVIDENCE_LABELS, PRIORITY_LABELS, TASK_STATUS_LABELS, priorityTone, taskStatusTone } from "./labels";
import { buttonClass, Field, inputClass, Pill, ProgressBar } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

export type TaskDTO = {
  id: string;
  title: string;
  description: string | null;
  kind: "CHECK" | "COUNTER";
  target: number;
  progress: number;
  status: string;
  priority: string;
  recurrence: string;
  required: boolean;
  evidenceRequired: boolean;
  evidenceCount: number;
  expectedOutput: string | null;
  actualOutput: string | null;
  outputAchieved: boolean | null;
  expectedOutcome: string | null;
  actualOutcome: string | null;
  outcomeAchieved: boolean | null;
  dueLabel: string | null;
  overdue: boolean;
  goal: { id: string; title: string } | null;
  mission: { id: string; title: string } | null;
  orphan: boolean;
};

type Panel = "none" | "block" | "evidence" | "result";

export default function TaskItem({ task, people }: { task: TaskDTO; people: { id: string; name: string }[] }) {
  const { run, error, pending } = useTeamAction();
  const [panel, setPanel] = useState<Panel>("none");
  const closed = task.status === "COMPLETED" || task.status === "CANCELLED";
  const blocked = task.status === "BLOCKED";
  const url = `/api/team/tasks/${task.id}`;

  const toggle = (next: Panel) => setPanel((current) => (current === next ? "none" : next));

  return (
    <li
      className={`rounded-2xl border bg-white p-4 shadow-sm ${
        blocked ? "border-red-200" : closed ? "border-slate-100 opacity-80" : "border-slate-200"
      }`}
    >
      <div className="flex items-start gap-3">
        {task.kind === "CHECK" ? (
          <button
            type="button"
            disabled={pending || task.status === "CANCELLED"}
            onClick={() => run(url, "PATCH", closed ? { action: "reopen" } : { action: "complete" })}
            className={`mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 transition ${
              task.status === "COMPLETED"
                ? "border-emerald-500 bg-emerald-500 text-white"
                : "border-slate-300 text-transparent hover:border-blue-500 hover:text-blue-500"
            }`}
            aria-label={task.status === "COMPLETED" ? `Rouvrir « ${task.title} »` : `Terminer « ${task.title} »`}
          >
            <Check size={20} strokeWidth={3} />
          </button>
        ) : null}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill tone={priorityTone(task.priority)}>{PRIORITY_LABELS[task.priority]}</Pill>
            {task.status !== "TODO" ? <Pill tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Pill> : null}
            {!task.required ? <Pill>Optionnelle</Pill> : null}
            {task.evidenceRequired ? <Pill tone={task.evidenceCount > 0 ? "green" : "yellow"}>Preuve {task.evidenceCount > 0 ? "✓" : "requise"}</Pill> : null}
            {task.orphan ? <Pill tone="yellow">Sans finalité</Pill> : null}
            {task.overdue && !closed ? <Pill tone="red">En retard</Pill> : null}
          </div>
          <p className={`mt-1.5 font-semibold text-slate-900 ${task.status === "COMPLETED" && task.kind === "CHECK" ? "line-through decoration-slate-400" : ""}`}>
            {task.title}
          </p>
          {task.description ? <p className="mt-0.5 text-sm text-slate-500">{task.description}</p> : null}
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
            {task.goal ? <span>Objectif : {task.goal.title}</span> : null}
            {task.mission ? <span>Mission : {task.mission.title}</span> : null}
            {task.dueLabel ? <span>Échéance : {task.dueLabel}</span> : null}
          </div>
          {task.expectedOutput || task.expectedOutcome ? (
            <dl className="mt-2 grid gap-1 rounded-xl bg-slate-50 p-2 text-xs text-slate-600 sm:grid-cols-2">
              {task.expectedOutput ? (
                <div>
                  <dt className="font-semibold">Output attendu</dt>
                  <dd>
                    {task.expectedOutput}
                    {task.actualOutput ? ` → ${task.actualOutput}` : ""}
                    {task.outputAchieved !== null ? (task.outputAchieved ? " ✓" : " ✗") : ""}
                  </dd>
                </div>
              ) : null}
              {task.expectedOutcome ? (
                <div>
                  <dt className="font-semibold">Outcome attendu</dt>
                  <dd>
                    {task.expectedOutcome}
                    {task.actualOutcome ? ` → ${task.actualOutcome}` : ""}
                    {task.outcomeAchieved !== null ? (task.outcomeAchieved ? " ✓" : " ✗") : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      </div>

      {task.kind === "COUNTER" ? (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            className={`${buttonClass.secondary} h-11 w-11 px-0`}
            disabled={pending || task.progress === 0 || task.status === "CANCELLED"}
            onClick={() => run(url, "PATCH", { action: "increment", delta: -1 })}
            aria-label={`Retirer 1 à ${task.title}`}
          >
            <Minus size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-center text-lg font-bold tabular-nums text-slate-900" aria-live="polite">
              {task.progress} <span className="text-slate-400">/ {task.target}</span>
            </p>
            <ProgressBar
              value={(task.progress / Math.max(1, task.target)) * 100}
              tone={task.progress >= task.target ? "green" : "blue"}
              label={`${task.title} : ${task.progress} sur ${task.target}`}
            />
          </div>
          <button
            type="button"
            className={`${buttonClass.primary} h-11 w-11 px-0`}
            disabled={pending || task.status === "CANCELLED"}
            onClick={() => run(url, "PATCH", { action: "increment", delta: 1 })}
            aria-label={`Ajouter 1 à ${task.title}`}
          >
            <Plus size={20} />
          </button>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {task.kind === "COUNTER" && !closed ? (
          <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => run(url, "PATCH", { action: "complete" })}>
            <Check size={16} /> Terminer
          </button>
        ) : null}
        {task.kind === "COUNTER" && closed ? (
          <button type="button" className={buttonClass.ghost} disabled={pending} onClick={() => run(url, "PATCH", { action: "reopen" })}>
            <RotateCcw size={16} /> Rouvrir
          </button>
        ) : null}
        {!closed && !blocked ? (
          <button type="button" className={buttonClass.ghost} onClick={() => toggle("block")} aria-expanded={panel === "block"}>
            <AlertOctagon size={16} /> Bloquer
          </button>
        ) : null}
        <button type="button" className={buttonClass.ghost} onClick={() => toggle("evidence")} aria-expanded={panel === "evidence"}>
          <Link2 size={16} /> Preuve{task.evidenceCount > 0 ? ` (${task.evidenceCount})` : ""}
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => toggle("result")} aria-expanded={panel === "result"}>
          <PenLine size={16} /> Résultat
        </button>
      </div>

      <ErrorText error={error} />

      {panel === "block" ? <BlockForm taskId={task.id} people={people} onDone={() => setPanel("none")} /> : null}
      {panel === "evidence" ? <EvidenceForm taskId={task.id} onDone={() => setPanel("none")} /> : null}
      {panel === "result" ? <ResultForm task={task} onDone={() => setPanel("none")} /> : null}
    </li>
  );
}

function BlockForm({ taskId, people, onDone }: { taskId: string; people: { id: string; name: string }[]; onDone: () => void }) {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="mt-3 space-y-3 rounded-xl bg-red-50/60 p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const ok = await run("/api/team/blockers", "POST", {
          taskId,
          title: data.get("title"),
          priority: data.get("priority"),
          responsibleId: data.get("responsibleId") || null,
        });
        if (ok) onDone();
      }}
    >
      <Field label="Qu'est-ce qui vous bloque ?">
        <input name="title" required maxLength={200} className={inputClass} placeholder="J'attends les logos de l'université…" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Priorité">
          <select name="priority" className={inputClass} defaultValue="HIGH">
            <option value="CRITICAL">Critique</option>
            <option value="HIGH">Haute</option>
            <option value="NORMAL">Normale</option>
          </select>
        </Field>
        <Field label="Qui doit agir ?">
          <select name="responsibleId" className={inputClass} defaultValue="">
            <option value="">À définir par le manager</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <button type="submit" className={buttonClass.danger} disabled={pending}>
        Déclarer le blocage
      </button>
      <ErrorText error={error} />
    </form>
  );
}

function EvidenceForm({ taskId, onDone }: { taskId: string; onDone: () => void }) {
  const { run, error, pending } = useTeamAction();
  return (
    <form
      className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const ok = await run(`/api/team/tasks/${taskId}/evidence`, "POST", {
          type: data.get("type"),
          url: data.get("url") || null,
          note: data.get("note") || null,
        });
        if (ok) onDone();
      }}
    >
      <Field label="Type de preuve">
        <select name="type" className={inputClass} defaultValue="LINK">
          {Object.entries(EVIDENCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Lien (TikTok, Drive, ticket…)">
        <input name="url" type="url" inputMode="url" className={inputClass} placeholder="https://" />
      </Field>
      <Field label="Note">
        <input name="note" maxLength={1000} className={inputClass} placeholder="RDV avec le doyen, compte rendu…" />
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Ajouter la preuve
      </button>
      <ErrorText error={error} />
    </form>
  );
}

function ResultForm({ task, onDone }: { task: TaskDTO; onDone: () => void }) {
  const { run, error, pending } = useTeamAction();
  const tri = (value: FormDataEntryValue | null) => (value === "yes" ? true : value === "no" ? false : null);
  return (
    <form
      className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const ok = await run(`/api/team/tasks/${task.id}`, "PATCH", {
          action: "result",
          actualOutput: data.get("actualOutput") || null,
          outputAchieved: tri(data.get("outputAchieved")),
          actualOutcome: data.get("actualOutcome") || null,
          outcomeAchieved: tri(data.get("outcomeAchieved")),
        });
        if (ok) onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Output réel (ce qui a été produit)">
          <input name="actualOutput" defaultValue={task.actualOutput ?? ""} maxLength={1000} className={inputClass} placeholder="4 réponses" />
        </Field>
        <Field label="Output atteint ?">
          <select name="outputAchieved" className={inputClass} defaultValue={task.outputAchieved === null ? "" : task.outputAchieved ? "yes" : "no"}>
            <option value="">Non évalué</option>
            <option value="yes">Oui</option>
            <option value="no">Non</option>
          </select>
        </Field>
        <Field label="Outcome réel (effet pour ACADIA)">
          <input name="actualOutcome" defaultValue={task.actualOutcome ?? ""} maxLength={1000} className={inputClass} placeholder="1 rendez-vous" />
        </Field>
        <Field label="Outcome atteint ?">
          <select name="outcomeAchieved" className={inputClass} defaultValue={task.outcomeAchieved === null ? "" : task.outcomeAchieved ? "yes" : "no"}>
            <option value="">Non évalué</option>
            <option value="yes">Oui</option>
            <option value="no">Non</option>
          </select>
        </Field>
      </div>
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Enregistrer le résultat
      </button>
      <ErrorText error={error} />
    </form>
  );
}
