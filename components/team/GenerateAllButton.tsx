"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

/** Génère (idempotent) les tâches du jour pour toute l'équipe — utile sans planificateur. */
export default function GenerateAllButton() {
  const { run, error, pending } = useTeamAction();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="text-right">
      <button
        type="button"
        className={buttonClass.secondary}
        disabled={pending}
        onClick={async () => {
          const result = await run<{ created: number; members: number }>("/api/team/tasks/generate", "POST", { everyone: true });
          if (result) setMessage(`${result.created} tâche(s) créée(s) pour ${result.members} personne(s).`);
        }}
      >
        <RefreshCw size={16} /> Générer les tâches du jour
      </button>
      {message ? <p className="mt-1 text-xs text-slate-500">{message}</p> : null}
      <ErrorText error={error} />
    </div>
  );
}
