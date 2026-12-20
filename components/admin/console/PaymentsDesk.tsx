"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, RefreshCw, Search, X } from "lucide-react";

import { buttonClass, inputClass, Notice, Pill, Section } from "@/components/data/ui";
import { formatCdf, formatUsd } from "@/lib/core/billing/access";
import { formatMsisdn, operatorLabel } from "@/lib/core/stages/momo";
import type { DeskFilter, DeskPayment } from "@/lib/server/admin/PaymentsDesk";

import { api, when } from "./api";

const TABS: Array<{ id: DeskFilter; label: string }> = [
  { id: "a_verifier", label: "À vérifier" },
  { id: "confirme", label: "Confirmés" },
  { id: "refuse", label: "Refusés ou annulés" },
];

const DEFAULT_REASON = "Nous n'avons pas retrouvé ce paiement. Vérifiez le numéro de transaction dans votre SMS.";

export default function PaymentsDesk() {
  const [tab, setTab] = useState<DeskFilter>("a_verifier");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ key: string; owner: boolean; rows: DeskPayment[]; error: string | null } | null>(null);
  const key = `${tab}|${search}`;

  const load = useCallback(async () => {
    const r = await api<{ owner: boolean; payments: DeskPayment[] }>(`/api/admin/payments?${new URLSearchParams({ status: tab, q: search })}`);
    setResult({ key: `${tab}|${search}`, owner: r.ok && r.data.owner, rows: r.ok ? r.data.payments : [], error: r.ok ? null : r.error });
  }, [tab, search]);
  useEffect(() => {
    // Liste chargée à l'ouverture et à chaque changement de filtre.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const current = result?.key === key ? result : null;
  return (
    <Section
      title="Paiements"
      description="Retrouvez chaque paiement sur votre téléphone Mobile Money (montant, numéro d'envoi, numéro de transaction) avant de confirmer. La confirmation ouvre l'accès tout de suite."
      action={
        <button type="button" className={buttonClass.secondary} onClick={() => void load()}>
          <RefreshCw size={16} aria-hidden /> Actualiser
        </button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrer les paiements">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={tab === t.id ? buttonClass.secondary : buttonClass.ghost}>
              {t.label}
            </button>
          ))}
        </div>
        <form
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
          }}
        >
          <input className={`${inputClass} sm:w-72`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, e-mail, transaction, téléphone" aria-label="Rechercher un paiement" />
          <button type="submit" className={buttonClass.secondary} aria-label="Rechercher">
            <Search size={16} aria-hidden />
          </button>
        </form>
      </div>
      {current?.error ? <Notice tone="error">{current.error}</Notice> : null}
      {!current ? (
        <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
          <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
        </p>
      ) : current.rows.length ? (
        <ul className="space-y-3">
          {current.rows.map((p) => (
            <PaymentRow key={`${p.kind}:${p.id}`} payment={p} owner={current.owner} onDone={() => void load()} />
          ))}
        </ul>
      ) : current.error ? null : (
        <p className="text-sm text-slate-600">{search ? "Aucun paiement ne correspond à cette recherche." : tab === "a_verifier" ? "Aucun paiement à vérifier." : "Aucun paiement ici pour l'instant."}</p>
      )}
    </Section>
  );
}

function PaymentRow({ payment: p, owner, onDone }: { payment: DeskPayment; owner: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<"idle" | "confirm" | "reject" | "cancel">("idle");
  const [reason, setReason] = useState(DEFAULT_REASON);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (action: "confirm" | "reject" | "cancel") => {
    setBusy(true);
    setError(null);
    const r = await api("/api/admin/payments", { method: "POST", body: { kind: p.kind, id: p.id, action, reason: action === "confirm" ? "" : reason } });
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  };

  return (
    <li className="rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <Pill tone={p.service === "Interprétation" ? "blue" : p.service === "Stage" ? "neutral" : "green"}>{p.service}</Pill>
            <span className="font-bold text-slate-900">{p.student.name}</span>
            <span className="break-all text-sm text-slate-600">{p.student.email}</span>
          </p>
          {p.subject ? <p className="mt-1 text-sm text-slate-700">« {p.subject} »</p> : null}
        </div>
        <p className="text-right text-xl font-extrabold tabular-nums text-slate-900">
          {formatUsd(p.amountUsd)}
          {p.amountCdf ? <span className="block text-xs font-semibold text-slate-600">{formatCdf(p.amountCdf)}</span> : null}
        </p>
      </div>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Transaction", p.transactionId ?? "—"],
          ["Envoyé depuis", p.senderPhone ? formatMsisdn(p.senderPhone) : "—"],
          ["Reçu sur", `${p.operator ? `${operatorLabel(p.operator)} ` : ""}${p.number ? formatMsisdn(p.number) : "—"}`],
          ["Déclaré le", when(p.declaredAt)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold text-slate-500">{label}</dt>
            <dd className="break-words font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      {p.decidedAt || p.reason ? (
        <p className="mt-3 text-sm text-slate-600">
          {p.status === "confirme" ? "Confirmé" : p.status === "annule" ? "Annulé" : "Refusé"} le {when(p.decidedAt)}
          {p.decidedBy ? ` par ${p.decidedBy}` : ""}
          {p.reason ? `. Motif : ${p.reason}` : ""}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {p.status === "a_verifier" && mode === "idle" ? (
          <>
            <button type="button" className={buttonClass.primary} onClick={() => setMode("confirm")}>
              <Check size={16} aria-hidden /> Confirmer
            </button>
            <button type="button" className={buttonClass.secondary} onClick={() => setMode("reject")}>
              <X size={16} aria-hidden /> Refuser
            </button>
          </>
        ) : null}
        {mode === "confirm" ? (
          <>
            <span className="text-sm font-semibold text-slate-900">
              Avez-vous bien reçu {formatUsd(p.amountUsd)} avec la transaction {p.transactionId} ?
            </span>
            <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => void decide("confirm")}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} Oui, ouvrir l&apos;accès
            </button>
            <button type="button" className={buttonClass.ghost} onClick={() => setMode("idle")}>
              Annuler
            </button>
          </>
        ) : null}
        {p.status === "confirme" && p.kind === "acadia" && owner && mode === "idle" ? (
          <button
            type="button"
            className={buttonClass.ghost}
            onClick={() => {
              setReason("Ce paiement a été confirmé par erreur.");
              setMode("cancel");
            }}
          >
            Confirmé par erreur : refermer l&apos;accès
          </button>
        ) : null}
        {mode === "reject" || mode === "cancel" ? (
          <form
            className="w-full space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void decide(mode);
            }}
          >
            {p.kind === "acadia" ? (
              <label className="block text-xs font-semibold text-slate-600">
                Motif (l&apos;étudiant le verra)
                <textarea className={`${inputClass} mt-1 min-h-16 py-2`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} required />
              </label>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={buttonClass.secondary} disabled={busy}>
                {mode === "reject" ? "Refuser ce paiement" : "Refermer l'accès"}
              </button>
              <button type="button" className={buttonClass.ghost} onClick={() => setMode("idle")}>
                Annuler
              </button>
            </div>
          </form>
        ) : null}
      </div>
      {error ? (
        <p className="mt-2 text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}
