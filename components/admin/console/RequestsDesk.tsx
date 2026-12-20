"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { buttonClass, inputClass, Notice, Pill, Section } from "@/components/data/ui";
import { UNLOCK_HOURS } from "@/lib/core/billing/access";
import type { RequestRow } from "@/lib/server/admin/SupportService";

import { api, when } from "./api";

export default function RequestsDesk() {
  const [tab, setTab] = useState<"open" | "handled">("open");
  const [result, setResult] = useState<{ tab: string; rows: RequestRow[]; error: string | null } | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ requests: RequestRow[] }>(`/api/admin/requests?status=${tab}`);
    setResult({ tab, rows: r.ok ? r.data.requests : [], error: r.ok ? null : r.error });
  }, [tab]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const current = result?.tab === tab ? result : null;

  return (
    <Section title="Demandes des étudiants" description="Corriger un sujet déjà payé, rouvrir les questions d'une enquête, régler un problème de paiement.">
      <div className="mb-4 flex gap-2" role="tablist" aria-label="Filtrer les demandes">
        {(["open", "handled"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={tab === t ? buttonClass.secondary : buttonClass.ghost}>
            {t === "open" ? "À traiter" : "Traitées"}
          </button>
        ))}
      </div>
      {current?.error ? <Notice tone="error">{current.error}</Notice> : null}
      {!current ? (
        <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
          <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
        </p>
      ) : current.rows.length ? (
        <ul className="space-y-3">
          {current.rows.map((r) => (
            <RequestItem key={r.id} request={r} onDone={() => void load()} />
          ))}
        </ul>
      ) : current.error ? null : (
        <p className="text-sm text-slate-600">{tab === "open" ? "Aucune demande à traiter." : "Aucune demande traitée pour l'instant."}</p>
      )}
    </Section>
  );
}

const EFFECT: Partial<Record<RequestRow["kind"], string>> = {
  subject: "Accepter remplace le sujet payé. Refusez s'il s'agit d'un autre travail : il doit être payé à part.",
  questions: `Accepter rouvre les questions pendant ${UNLOCK_HOURS} heures. L'étudiant pourra alors modifier une enquête qui a déjà des réponses.`,
};

function RequestItem({ request: r, onDone }: { request: RequestRow; onDone: () => void }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (decision: "accept" | "refuse") => {
    setBusy(true);
    setError(null);
    const res = await api("/api/admin/requests", { method: "POST", body: { id: r.id, decision, answer } });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error);
  };
  return (
    <li className="space-y-3 rounded-2xl border border-slate-200 p-4">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone={r.kind === "payment" ? "yellow" : "blue"}>{r.kindLabel}</Pill>
        <span className="font-bold text-slate-900">{r.student.name}</span>
        <span className="break-all text-slate-600">{r.student.email}</span>
        <span className="text-slate-500">{when(r.createdAt)}</span>
      </p>
      {r.kind === "subject" ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold text-slate-500">Sujet payé</dt>
            <dd className="text-slate-800">{r.currentSubject ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Sujet demandé</dt>
            <dd className="font-semibold text-slate-900">{r.proposedSubject}</dd>
          </div>
        </dl>
      ) : null}
      <p className="whitespace-pre-line text-sm text-slate-800">{r.message}</p>
      {r.status === "open" ? (
        <>
          {EFFECT[r.kind] ? <p className="text-xs text-slate-600">{EFFECT[r.kind]}</p> : null}
          <label className="block text-xs font-semibold text-slate-600">
            Réponse à l&apos;étudiant (obligatoire pour refuser)
            <textarea className={`${inputClass} mt-1 min-h-16 py-2`} value={answer} maxLength={500} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => void decide("accept")}>
              {r.kind === "subject" || r.kind === "questions" ? "Accepter" : "Répondre et clore"}
            </button>
            <button type="button" className={buttonClass.secondary} disabled={busy || answer.trim().length < 5} onClick={() => void decide("refuse")}>
              Refuser
            </button>
          </div>
        </>
      ) : (
        <p className="text-sm text-slate-600">
          {r.status === "accepted" ? "Acceptée" : "Refusée"} le {when(r.handledAt)}
          {r.answer ? `. Réponse : ${r.answer}` : ""}
        </p>
      )}
      {error ? (
        <p className="text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}
