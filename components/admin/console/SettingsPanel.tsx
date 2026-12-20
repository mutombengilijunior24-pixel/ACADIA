"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { buttonClass, inputClass, Notice, Pill, Section } from "@/components/data/ui";
import { MomoAccountsPanel } from "@/components/stages/MomoAccountsPanel";
import { formatDue, type BillingSettings } from "@/lib/core/billing/access";

import { api } from "./api";

type Form = { questionnaireUsd: string; interpretationUsd: string; cdfPerUsd: string; currency: BillingSettings["currency"]; delay: string; freeAiGenerations: string };

const toForm = (s: BillingSettings): Form => ({
  questionnaireUsd: String(s.questionnaireUsd).replace(".", ","),
  interpretationUsd: String(s.interpretationUsd).replace(".", ","),
  cdfPerUsd: s.cdfPerUsd ? String(s.cdfPerUsd) : "",
  currency: s.currency,
  delay: s.delay,
  freeAiGenerations: String(s.freeAiGenerations),
});
const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const fromForm = (f: Form, active: boolean): BillingSettings => ({
  active,
  questionnaireUsd: num(f.questionnaireUsd),
  interpretationUsd: num(f.interpretationUsd),
  cdfPerUsd: f.cdfPerUsd.trim() ? num(f.cdfPerUsd) : null,
  currency: f.currency,
  delay: f.delay.trim(),
  freeAiGenerations: num(f.freeAiGenerations),
});

export default function SettingsPanel() {
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api<{ settings: BillingSettings }>("/api/admin/billing-settings").then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setSettings(r.data.settings);
        setForm(toForm(r.data.settings));
      } else setMessage({ tone: "error", text: r.error });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (next: BillingSettings, success: (keptOpen: number) => string) => {
    setBusy(true);
    setMessage(null);
    const r = await api<{ settings: BillingSettings; keptOpen: number }>("/api/admin/billing-settings", { method: "PUT", body: next });
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    setSettings(r.data.settings);
    setForm(toForm(r.data.settings));
    setMessage({ tone: "success", text: success(r.data.keptOpen) });
  };

  if (!settings || !form)
    return message ? (
      <Notice tone="error">{message.text}</Notice>
    ) : (
      <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
        <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
      </p>
    );
  const draft = fromForm(form, settings.active);
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  return (
    <div className="space-y-5">
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Section
        title="Paiement"
        description={settings.active ? "Le paiement est allumé : publier un questionnaire et voir une interprétation sont payants." : "Le paiement est éteint : tout est ouvert gratuitement, personne ne doit payer."}
        action={<Pill tone={settings.active ? "green" : "yellow"}>{settings.active ? "Allumé" : "Éteint"}</Pill>}
      >
        {confirming ? (
          <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p>
              {settings.active
                ? "Éteindre le paiement ouvre gratuitement tous les services à tout le monde, immédiatement."
                : "Les enquêtes déjà publiées et les interprétations déjà obtenues resteront ouvertes. Tout le reste deviendra payant, immédiatement."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass.primary}
                disabled={busy}
                onClick={() => void save({ ...settings, active: !settings.active }, (kept) => (settings.active ? "Paiement éteint." : `Paiement allumé. Travaux existants gardés ouverts : ${kept}.`))}
              >
                {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null} {settings.active ? "Oui, éteindre" : "Oui, allumer"}
              </button>
              <button type="button" className={buttonClass.ghost} onClick={() => setConfirming(false)}>
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={settings.active ? buttonClass.secondary : buttonClass.primary} onClick={() => setConfirming(true)}>
            {settings.active ? "Éteindre le paiement" : "Allumer le paiement"}
          </button>
        )}
      </Section>

      <Section title="Prix" description="Le nouveau prix s'applique aux prochains paiements ; ceux déjà déclarés gardent leur montant.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft, () => "Réglages enregistrés.");
          }}
        >
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Publier un questionnaire ($)" value={form.questionnaireUsd} onChange={(v) => set({ questionnaireUsd: v })} />
            <Field label="Interpréter des données ($)" value={form.interpretationUsd} onChange={(v) => set({ interpretationUsd: v })} />
            <Field label="Créations avec l'IA offertes par compte" value={form.freeAiGenerations} onChange={(v) => set({ freeAiGenerations: v })} />
            <label className="block text-xs font-semibold text-slate-600">
              Montant demandé à l&apos;étudiant
              <select className={`${inputClass} mt-1`} value={form.currency} onChange={(e) => set({ currency: e.target.value as Form["currency"] })}>
                <option value="usd">En dollars</option>
                <option value="both">En dollars, ou l&apos;équivalent en francs</option>
                <option value="cdf">En francs congolais</option>
              </select>
            </label>
            <Field label="Francs pour 1 dollar" value={form.cdfPerUsd} onChange={(v) => set({ cdfPerUsd: v })} placeholder="Votre taux du jour" required={form.currency !== "usd"} />
            <Field label="Délai annoncé" value={form.delay} onChange={(v) => set({ delay: v })} numeric={false} />
          </div>
          {Number.isFinite(draft.questionnaireUsd) && Number.isFinite(draft.interpretationUsd) ? (
            <p className="text-sm text-slate-700">
              L&apos;étudiant verra : <span className="font-semibold">{formatDue(draft.questionnaireUsd, draft)}</span> pour un questionnaire,{" "}
              <span className="font-semibold">{formatDue(draft.interpretationUsd, draft)}</span> pour une interprétation.
            </p>
          ) : null}
          <button type="submit" className={buttonClass.primary} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null} Enregistrer
          </button>
        </form>
      </Section>
      <MomoAccountsPanel />
    </div>
  );
}

function Field({ label, value, onChange, placeholder, required = true, numeric = true }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; required?: boolean; numeric?: boolean }) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <input className={`${inputClass} mt-1`} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} required={required} inputMode={numeric ? "decimal" : undefined} />
    </label>
  );
}
