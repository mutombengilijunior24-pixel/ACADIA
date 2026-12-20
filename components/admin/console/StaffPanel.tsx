"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { buttonClass, inputClass, Notice, Pill, Section } from "@/components/data/ui";
import { formatMsisdn } from "@/lib/core/stages/momo";
import type { StaffRow } from "@/lib/server/admin/StaffService";

import { AccountPicker, type PickedAccount } from "./AccountPicker";
import { api, type ApiResult } from "./api";

type Draft = { userId: string; email: string; displayName: string; phone: string; showAsContact: boolean; active: boolean };

export default function StaffPanel() {
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = (r: ApiResult<{ staff: StaffRow[] }>, success: string) => {
    if (r.ok) setStaff(r.data.staff);
    setMessage(r.ok ? { tone: "success", text: success } : { tone: "error", text: r.error });
    return r.ok;
  };
  useEffect(() => {
    let cancelled = false;
    void api<{ staff: StaffRow[] }>("/api/admin/staff").then((r) => {
      if (cancelled) return;
      if (r.ok) setStaff(r.data.staff);
      else setMessage({ tone: "error", text: r.error });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async ({ userId, displayName, phone, showAsContact, active }: Draft) => {
    setBusy(true);
    const ok = apply(await api("/api/admin/staff", { method: "PUT", body: { userId, displayName, phone, showAsContact, active } }), "Enregistré.");
    setBusy(false);
    if (ok) setDraft(null);
  };
  const pick = (a: PickedAccount) => {
    setMessage(null);
    setDraft({ userId: a.id, email: a.email, displayName: a.name, phone: "", showAsContact: true, active: true });
  };

  return (
    <Section title="Administrateurs de compte" description="Ils confirment les paiements et traitent les demandes. Ils ne voient ni les revenus, ni les réglages, et ne peuvent pas confirmer leur propre paiement.">
      {message ? (
        <div className="mb-4">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      ) : null}
      {draft ? (
        <form
          className="mb-5 space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft);
          }}
        >
          <p className="break-all text-sm font-semibold text-slate-900">{draft.email}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">
              Nom affiché aux étudiants
              <input className={`${inputClass} mt-1`} value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} required maxLength={80} />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Téléphone (WhatsApp)
              <input className={`${inputClass} mt-1`} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} required inputMode="tel" placeholder="+243 …" />
            </label>
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.showAsContact} onChange={(e) => setDraft({ ...draft, showAsContact: e.target.checked })} />
            Afficher comme contact d&apos;urgence aux étudiants connectés (la personne doit être d&apos;accord)
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
            Accès actif à la console
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass.primary} disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null} Enregistrer
            </button>
            <button type="button" className={buttonClass.ghost} onClick={() => setDraft(null)}>
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <div className="mb-5">
          <p className="mb-2 text-sm font-semibold text-slate-900">Ajouter un administrateur</p>
          <AccountPicker exclude={(staff ?? []).map((s) => s.userId)} actionLabel="Choisir" onPick={pick} />
          <p className="mt-2 text-xs text-slate-600">La personne crée d&apos;abord un compte ACADIA normal. Pour apparaître vous-même comme contact, ajoutez aussi votre compte.</p>
        </div>
      )}
      {staff === null && !message ? (
        <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
          <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
        </p>
      ) : staff?.length ? (
        <ul className="space-y-2">
          {staff.map((s) => (
            <li key={s.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 text-sm">
              <div className="min-w-0">
                <p className="font-bold text-slate-900">{s.displayName}</p>
                <p className="break-all text-slate-600">
                  {s.email} · {formatMsisdn(s.phone)}
                </p>
                <p className="mt-1 flex flex-wrap gap-2">
                  <Pill tone={s.active ? "green" : "neutral"}>{s.active ? "Actif" : "Suspendu"}</Pill>
                  {s.showAsContact && s.active ? <Pill tone="blue">Contact d&apos;urgence affiché</Pill> : null}
                </p>
              </div>
              {removing === s.userId ? (
                <span className="flex flex-wrap items-center gap-2 text-rose-800">
                  Retirer tous ses droits ?
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    onClick={async () => {
                      apply(await api(`/api/admin/staff?userId=${encodeURIComponent(s.userId)}`, { method: "DELETE" }), "Administrateur retiré.");
                      setRemoving(null);
                    }}
                  >
                    Oui, retirer
                  </button>
                  <button type="button" className={buttonClass.ghost} onClick={() => setRemoving(null)}>
                    Annuler
                  </button>
                </span>
              ) : (
                <span className="flex gap-1">
                  <button
                    type="button"
                    className={buttonClass.ghost}
                    onClick={() => setDraft({ userId: s.userId, email: s.email, displayName: s.displayName, phone: formatMsisdn(s.phone), showAsContact: s.showAsContact, active: s.active })}
                  >
                    Modifier
                  </button>
                  <button type="button" className={buttonClass.ghost} onClick={() => setRemoving(s.userId)} aria-label={`Retirer ${s.displayName}`}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : staff ? (
        <p className="text-sm text-slate-600">Aucun administrateur de compte : seuls les propriétaires confirment les paiements.</p>
      ) : null}
    </Section>
  );
}
