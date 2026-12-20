"use client";

import { useState } from "react";

import { buttonClass, Notice } from "@/components/data/ui";
import { sameSubject, subjectChangeAllowed, type AccessState } from "@/lib/core/billing/access";

import { RequestForm } from "./RequestForm";

/**
 * Verrou du sujet après paiement : un autre sujet est refusé (le serveur le refuse aussi),
 * une correction passe par une demande à l'équipe, et un sujet corrigé par l'équipe s'applique d'un clic.
 */
export function useSubjectLock(state: AccessState | null, currentTitle: string | null) {
  const locked = state?.lockedSubject ?? null;
  const [refused, setRefused] = useState<string | null>(null);
  return {
    locked,
    refused,
    /** true si ce titre peut être enregistré. */
    accept: (title: string) => {
      const ok = !locked || subjectChangeAllowed(title, locked, currentTitle);
      setRefused(ok ? null : title);
      return ok;
    },
  };
}

export function SubjectLockNotice({ state, lock, currentTitle, onApply }: { state: AccessState | null; lock: ReturnType<typeof useSubjectLock>; currentTitle: string | null; onApply: (subject: string) => void }) {
  if (!lock.locked || !state?.scope) return null;
  if (currentTitle && !sameSubject(currentTitle, lock.locked))
    return (
      <Notice
        tone="success"
        title="Votre sujet corrigé a été accepté"
        action={
          <button type="button" className={buttonClass.primary} onClick={() => onApply(lock.locked!)}>
            Appliquer ce sujet
          </button>
        }
      >
        Nouveau sujet : « {lock.locked} ».
      </Notice>
    );
  return (
    <Notice tone={lock.refused ? "warning" : "info"} title={lock.refused ? "Ce travail est payé pour un autre sujet" : "Sujet verrouillé"}>
      <p>
        {lock.refused ? `« ${lock.refused} » n'a pas été enregistré. ` : ""}Votre paiement couvre : « {lock.locked} ». Vous pouvez modifier vos objectifs et vos hypothèses ; pour un autre sujet, commencez une nouvelle interprétation.
      </p>
      <div className="mt-2">
        <RequestForm kind="subject" scope={state.scope} accessKey={state.key} subject={lock.refused ?? lock.locked} label="Demander une correction du sujet" />
      </div>
    </Notice>
  );
}
