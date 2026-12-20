"use client";

import { RefreshCw } from "lucide-react";

import { buttonClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

/** Relève tout de suite les chiffres réels d'ACADIA (sinon : automatique toutes les cinq minutes). */
export default function RefreshKpisButton() {
  const { run, error, pending } = useTeamAction();
  return (
    <div className="text-right">
      <button type="button" className={buttonClass.secondary} disabled={pending} onClick={() => run("/api/team/kpis/sync", "POST")}>
        <RefreshCw size={16} /> {pending ? "Relevé…" : "Relever maintenant"}
      </button>
      <ErrorText error={error} />
    </div>
  );
}
