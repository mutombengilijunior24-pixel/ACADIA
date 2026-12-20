"use client";

import { useState } from "react";
import { Loader2, Send } from "lucide-react";

import { buttonClass, inputClass, Notice } from "@/components/data/ui";
import type { AccessKey, RequestKind } from "@/lib/core/billing/access";

/** Demande à l'équipe, ouverte sur place : corriger le sujet payé ou rouvrir les questions d'une enquête. */
export function RequestForm({ kind, scope, accessKey, subject, label }: { kind: RequestKind; scope: string; accessKey?: AccessKey; subject?: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [proposed, setProposed] = useState(subject ?? "");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  if (state === "sent") return <Notice tone="success" title="Demande envoyée">Un administrateur vous répondra ; la réponse s&apos;affichera sur votre tableau de bord.</Notice>;
  if (!open)
    return (
      <button type="button" className={buttonClass.ghost} onClick={() => setOpen(true)}>
        {label}
      </button>
    );

  const send = async () => {
    setState("busy");
    setError(null);
    try {
      const res = await fetch("/api/billing/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, scope, key: accessKey, message, ...(kind === "subject" ? { proposedSubject: proposed } : {}) }) });
      if (res.ok) {
        setState("sent");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Votre demande n'a pas pu être envoyée.");
    } catch {
      setError("Connexion impossible : réessayez dans un instant.");
    }
    setState("idle");
  };

  return (
    <form
      className="w-full space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {kind === "subject" ? (
        <label className="block text-xs font-semibold text-slate-600">
          Sujet corrigé
          <input className={`${inputClass} mt-1`} value={proposed} maxLength={200} onChange={(e) => setProposed(e.target.value)} required />
        </label>
      ) : null}
      <label className="block text-xs font-semibold text-slate-600">
        {kind === "subject" ? "Pourquoi cette correction ?" : "Votre demande"}
        <textarea className={`${inputClass} mt-1 min-h-20 py-2`} value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} required />
      </label>
      {error ? (
        <p className="text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={state === "busy" || message.trim().length < 5}>
          {state === "busy" ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />} Envoyer la demande
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
    </form>
  );
}
