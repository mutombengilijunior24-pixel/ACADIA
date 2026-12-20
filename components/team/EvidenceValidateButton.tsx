"use client";

import { buttonClass } from "./ui";
import { ErrorText, useTeamAction } from "./useTeamAction";

/** Le serveur vérifie le droit de validation (manager/CEO, jamais sa propre preuve). */
export default function EvidenceValidateButton({ evidenceId }: { evidenceId: string }) {
  const { run, error, pending } = useTeamAction();
  return (
    <div>
      <button
        type="button"
        className={`${buttonClass.secondary} min-h-9`}
        disabled={pending}
        onClick={() => run(`/api/team/evidence/${evidenceId}/validate`, "POST")}
      >
        Valider
      </button>
      <ErrorText error={error} />
    </div>
  );
}
