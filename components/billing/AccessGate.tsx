"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { buttonClass, Notice } from "@/components/data/ui";

import { PaymentPanel } from "./PaymentPanel";
import type { AccessQuery } from "./useAccess";

/** N'affiche le contenu payant que si le serveur a répondu que l'accès est ouvert. */
export function AccessGate({ access, children, preview }: { access: AccessQuery; children: ReactNode; preview?: ReactNode }) {
  if (access.state?.granted) return <>{children}</>;
  if (access.status === "loading")
    return (
      <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
        <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Vérification de votre accès…
      </p>
    );
  if (access.status === "error" || !access.state)
    return (
      <Notice
        tone="error"
        title="Accès non vérifié"
        action={
          <button type="button" className={buttonClass.secondary} onClick={() => void access.refresh()}>
            Réessayer
          </button>
        }
      >
        {access.error ?? "Vérification impossible."} Votre travail est conservé.
      </Notice>
    );
  return (
    <div className="space-y-4">
      {preview}
      <PaymentPanel state={access.state} onState={access.apply} onGranted={() => void access.refresh()} />
    </div>
  );
}
