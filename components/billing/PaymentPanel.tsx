"use client";

import { useState } from "react";
import { Check, CheckCircle2, Clock, Copy, Loader2, Lock, MessageCircle, Phone, Send } from "lucide-react";

import { buttonClass, inputClass, Notice } from "@/components/data/ui";
import { ACCESS_LABELS, formatCdf, formatUsd, type AccessState, type Contact } from "@/lib/core/billing/access";
import { formatMsisdn, operatorLabel } from "@/lib/core/stages/momo";

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
      onClick={() =>
        void navigator.clipboard
          ?.writeText(value)
          .then(() => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1500);
          })
          .catch(() => undefined)
      }
    >
      {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {done ? "Copié" : "Copier"}
    </button>
  );
}

/** Administrateurs joignables en cas d'urgence, avec un message WhatsApp déjà rédigé. */
export function Contacts({ contacts, message }: { contacts: Contact[]; message: string }) {
  if (!contacts.length) return null;
  return (
    <div>
      <p className="text-sm font-semibold text-slate-900">Besoin d&apos;aide ? Contactez un administrateur</p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {contacts.map((c) => (
          <li key={c.phone} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200">
            <span>
              <span className="block font-semibold text-slate-900">{c.name}</span>
              <span className="tabular-nums text-slate-600">{formatMsisdn(c.phone)}</span>
            </span>
            <span className="flex gap-1">
              <a href={`tel:${c.phone}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Phone size={14} aria-hidden /> Appeler
              </a>
              <a href={`https://wa.me/${c.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
                <MessageCircle size={14} aria-hidden /> WhatsApp
              </a>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Accès fermé : ce que couvre le paiement, où payer, puis la déclaration du numéro de transaction.
 * L'accès ne s'ouvre qu'après la confirmation d'un administrateur.
 */
export function PaymentPanel({ state, onState, onGranted }: { state: AccessState; onState: (state: AccessState) => void; onGranted?: () => void }) {
  const offer = state.offer;
  const [correcting, setCorrecting] = useState(false);
  const [account, setAccount] = useState<string | null>(null);
  const [senderPhone, setSenderPhone] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!offer) return null;

  const label = ACCESS_LABELS[state.key];
  const declaration = offer.declaration;
  const number = account ?? offer.momo[0]?.number ?? "";
  const help = `Bonjour, je suis sur ACADIA : « ${label.title} » pour mon sujet « ${offer.subject ?? ""} ». Référence : ${offer.reference ?? "—"}.`;

  const post = async (url: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as AccessState & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Votre demande n'a pas pu être envoyée.");
        return;
      }
      setCorrecting(false);
      onState(data);
      if (data.granted) onGranted?.();
    } catch {
      setError("Connexion impossible : réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  };

  if (declaration?.status === "a_verifier" && !correcting) {
    return (
      <section className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-5" aria-label="Paiement en vérification">
        <p className="flex items-center gap-2 text-lg font-bold text-amber-950">
          <Clock size={20} className="text-amber-600" aria-hidden /> Paiement en vérification
        </p>
        <p className="text-sm text-slate-700">
          Un administrateur vérifie la réception, {offer.delay}. Cette page s&apos;ouvrira d&apos;elle-même ; vous pouvez aussi la quitter et revenir plus tard.
        </p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            ["Montant", declaration.amountCdf ? `${formatUsd(declaration.amountUsd)} (${formatCdf(declaration.amountCdf)})` : formatUsd(declaration.amountUsd)],
            ["Envoyé sur", `${declaration.operator ? `${operatorLabel(declaration.operator)} ` : ""}${formatMsisdn(declaration.number ?? "")}`],
            ["Depuis votre numéro", formatMsisdn(declaration.senderPhone ?? "")],
            ["Numéro de transaction", declaration.transactionId ?? "—"],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-semibold text-amber-800">{k}</dt>
              <dd className="break-words font-semibold text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => {
            setAccount(declaration.number);
            setSenderPhone(declaration.senderPhone ? formatMsisdn(declaration.senderPhone) : "");
            setTransactionId(declaration.transactionId ?? "");
            setCorrecting(true);
          }}
        >
          Corriger ma déclaration
        </button>
        <Contacts contacts={offer.contacts} message={`${help} J'ai payé, transaction ${declaration.transactionId ?? "—"}. Pouvez-vous confirmer ?`} />
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5" aria-label={label.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Lock size={18} className="text-indigo-600" aria-hidden /> {label.title}
          </p>
          {offer.subject ? (
            <p className="mt-1 text-sm text-slate-700">
              Pour votre sujet : <span className="font-semibold">« {offer.subject} »</span>
            </p>
          ) : null}
        </div>
        <p className="whitespace-nowrap text-2xl font-extrabold text-indigo-700">{offer.due}</p>
      </div>
      <ul className="grid gap-1.5 text-sm text-slate-800 sm:grid-cols-2">
        {label.covers.map((item) => (
          <li key={item} className="flex items-start gap-1.5">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> {item}
          </li>
        ))}
      </ul>
      <p className="rounded-xl bg-white p-3 text-sm text-slate-700 ring-1 ring-slate-200">Un paiement couvre un seul sujet, qui ne pourra plus changer. Relisez-le avant de payer.</p>

      {declaration?.status === "refuse" || declaration?.status === "annule" ? (
        <Notice tone="warning" title={declaration.status === "annule" ? "Accès refermé" : "Votre paiement n'a pas été confirmé"}>
          {declaration.reason ?? "Vérifiez le numéro de transaction dans votre SMS, puis déclarez-le à nouveau."}
        </Notice>
      ) : null}

      {offer.linkable ? (
        <Notice
          tone="success"
          title="Vous avez déjà payé l'interprétation de ce sujet"
          action={
            <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => void post("/api/billing/access/link", { scope: state.scope })}>
              Utiliser ce paiement
            </button>
          }
        >
          « {offer.linkable.subject} » : le même paiement ouvre aussi cette page.
        </Notice>
      ) : null}

      {!state.scope ? (
        <Notice tone="warning" title="Travail pas encore enregistré">Votre travail doit être enregistré dans votre compte avant le paiement. Vérifiez votre connexion, puis rechargez la page.</Notice>
      ) : !offer.subject ? (
        <Notice tone="info" title="Écrivez d'abord votre sujet">Le paiement couvre un sujet précis : indiquez-le, puis revenez ici.</Notice>
      ) : !offer.momo.length ? (
        <Notice tone="warning" title="Paiement momentanément indisponible">Aucun numéro Mobile Money n&apos;est ouvert pour l&apos;instant. Votre travail est conservé ; contactez l&apos;équipe ci-dessous.</Notice>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void post("/api/billing/access/declare", { key: state.key, scope: state.scope, account: number, senderPhone, transactionId });
          }}
        >
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900">1. Envoyez {offer.due} sur l&apos;un de ces numéros</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {offer.momo.map((m) => (
                <div key={m.number} className={`flex items-center justify-between gap-2 rounded-xl bg-white p-3 ring-1 ${number === m.number ? "ring-2 ring-indigo-500" : "ring-slate-200"}`}>
                  <label className="flex min-w-0 cursor-pointer items-center gap-3">
                    <input type="radio" name={`momo-${state.key}`} className="h-4 w-4" checked={number === m.number} onChange={() => setAccount(m.number)} />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-indigo-700">{operatorLabel(m.operator)}</span>
                      <span className="block font-bold tabular-nums text-slate-900">{formatMsisdn(m.number)}</span>
                      <span className="block text-xs text-slate-600">Au nom de : {m.name}</span>
                    </span>
                  </label>
                  <CopyButton value={m.number} label={`Copier le numéro ${formatMsisdn(m.number)}`} />
                </div>
              ))}
            </div>
          </fieldset>
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-800">
            <span>
              <span className="font-semibold">2. Motif du transfert</span>, si votre application le demande : <span className="font-mono font-bold">{offer.reference}</span>
            </span>
            <CopyButton value={offer.reference ?? ""} label="Copier la référence" />
          </p>
          <div>
            <p className="text-sm font-semibold text-slate-900">3. Déclarez votre paiement</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">
                Numéro depuis lequel vous avez payé
                <input className={`${inputClass} mt-1`} value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} inputMode="tel" placeholder="+243 …" autoComplete="tel" required />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Numéro de transaction (dans le SMS reçu)
                <input className={`${inputClass} mt-1 font-mono uppercase`} value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Ex. MP261220.1530.A12345" autoComplete="off" required />
              </label>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={buttonClass.primary} disabled={busy || transactionId.trim().length < 4 || !senderPhone.trim()}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />} J&apos;ai payé, envoyer pour vérification
            </button>
            {correcting ? (
              <button type="button" className={buttonClass.ghost} onClick={() => setCorrecting(false)}>
                Annuler
              </button>
            ) : null}
          </div>
          <p className="text-xs text-slate-600">Un administrateur vérifie la réception du paiement, {offer.delay}, puis votre accès s&apos;ouvre.</p>
        </form>
      )}
      {error ? (
        <p className="text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      <Contacts contacts={offer.contacts} message={help} />
    </section>
  );
}
