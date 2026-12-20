"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { buttonClass, Field, inputClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

type Person = { id: string; name: string };

export function CreateBlockerForm({ people, missions }: { people: Person[]; missions: { id: string; title: string }[] }) {
  const { run, error, pending } = useTeamAction();
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" className={buttonClass.primary} onClick={() => setOpen(true)}>
        <Plus size={16} /> Déclarer un blocage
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
        const ok = await run("/api/team/blockers", "POST", {
          title: value("title"),
          description: value("description"),
          priority: value("priority"),
          responsibleId: value("responsibleId"),
          deadline: value("deadline"),
          missionId: value("missionId"),
        });
        if (ok) setOpen(false);
      }}
    >
      <Field label="Blocage">
        <input name="title" required maxLength={200} className={inputClass} placeholder="J'attends les logos de l'université pour terminer la campagne" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Priorité">
          <select name="priority" className={inputClass} defaultValue="HIGH">
            <option value="CRITICAL">Critique</option>
            <option value="HIGH">Haute</option>
            <option value="NORMAL">Normale</option>
          </select>
        </Field>
        <Field label="Qui doit agir ?">
          <select name="responsibleId" className={inputClass} defaultValue="">
            <option value="">À désigner</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="À lever avant le">
          <input name="deadline" type="date" className={inputClass} />
        </Field>
        <Field label="Mission">
          <select name="missionId" className={inputClass} defaultValue="">
            <option value="">—</option>
            {missions.map((mission) => (
              <option key={mission.id} value={mission.id}>
                {mission.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Détails">
        <textarea name="description" rows={2} maxLength={5000} className={`${inputClass} py-2`} />
      </Field>
      <div className="flex gap-2">
        <button type="submit" className={buttonClass.danger} disabled={pending}>
          Déclarer
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function BlockerActions({
  blockerId,
  status,
  canResolve,
  canAssign,
  responsibleId,
  people,
}: {
  blockerId: string;
  status: string;
  canResolve: boolean;
  canAssign: boolean;
  responsibleId: string | null;
  people: Person[];
}) {
  const { run, error, pending } = useTeamAction();
  const [resolving, setResolving] = useState(false);
  const url = `/api/team/blockers/${blockerId}`;

  if (status === "RESOLVED") {
    return canResolve ? (
      <button type="button" className={buttonClass.ghost} disabled={pending} onClick={() => run(url, "PATCH", { action: "reopen" })}>
        Rouvrir
      </button>
    ) : null;
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {canAssign ? (
          <select
            aria-label="Désigner la personne qui doit agir"
            className={`${inputClass} w-auto`}
            value={responsibleId ?? ""}
            disabled={pending}
            onChange={(event) => event.target.value && run(url, "PATCH", { action: "assign", responsibleId: event.target.value })}
          >
            <option value="">Désigner qui agit…</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        ) : null}
        {canResolve && !resolving ? (
          <button type="button" className={buttonClass.primary} onClick={() => setResolving(true)}>
            Résoudre
          </button>
        ) : null}
      </div>
      {resolving ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await run(url, "PATCH", { action: "resolve", resolution: new FormData(event.currentTarget).get("resolution") });
            if (ok) setResolving(false);
          }}
        >
          <input name="resolution" required maxLength={2000} className={inputClass} placeholder="Comment le blocage a été levé" aria-label="Résolution" />
          <button type="submit" className={buttonClass.primary} disabled={pending}>
            Valider
          </button>
        </form>
      ) : null}
      <ErrorText error={error} />
    </div>
  );
}
