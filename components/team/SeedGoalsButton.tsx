"use client";

import { Target } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

export default function SeedGoalsButton() {
  const { run, error, pending } = useTeamAction();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        className={buttonClass.secondary}
        disabled={pending}
        onClick={async () => {
          const result = await run<{ goalsCreated: number }>("/api/team/admin/company-goals", "POST");
          if (result) setMessage(result.goalsCreated > 0 ? `${result.goalsCreated} objectif(s) ajouté(s).` : "Tous ces objectifs existent déjà.");
        }}
      >
        <Target size={16} /> Ajouter ces objectifs
      </button>
      {message ? <p className="mt-2 text-sm text-slate-600">{message}</p> : null}
      <ErrorText error={error} />
    </div>
  );
}
