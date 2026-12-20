"use client";

import { useEffect, useState } from "react";
import { BarChart3, CheckCircle2, ClipboardList } from "lucide-react";

import Reveal from "./Reveal";

// ============================================================
// Prix affichés à l'accueil : toujours ceux réglés dans la console,
// jamais un montant écrit ici. Rien n'est affiché tant que le paiement
// est éteint : tout est alors réellement gratuit.
// ============================================================

interface Prices {
  active: boolean;
  questionnaire: string;
  interpretation: string;
}

let cached: Promise<Prices | null> | null = null;
const loadPrices = () =>
  (cached ??= fetch("/api/billing/prices")
    .then((res) => (res.ok ? (res.json() as Promise<Prices>) : null))
    .catch(() => null));

function usePrices(): Prices | null {
  const [prices, setPrices] = useState<Prices | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadPrices().then((p) => !cancelled && setPrices(p));
    return () => {
      cancelled = true;
    };
  }, []);
  return prices;
}

/** Phrase courte sur le prix, vraie que le paiement soit allumé ou éteint. */
export function PriceTagline() {
  return usePrices()?.active ? "Préparez gratuitement, payez au moment de publier ou d'interpréter" : "Préparez gratuitement, sans carte bancaire";
}

/** Réponse de la FAQ : le prix réel quand le paiement est allumé. */
export function PriceAnswer({ whenFree }: { whenFree: string }) {
  const prices = usePrices();
  if (!prices?.active) return whenFree;
  return `Préparer votre travail est gratuit. Vous payez une fois par sujet, par Mobile Money : ${prices.questionnaire} pour publier votre questionnaire et recevoir les réponses, ${prices.interpretation} pour voir vos résultats interprétés et télécharger votre chapitre.`;
}

export default function Pricing() {
  const prices = usePrices();
  if (!prices?.active) return null;
  const offers = [
    {
      icon: ClipboardList,
      title: "Questionnaire",
      price: prices.questionnaire,
      free: "Créer, coller, importer, corriger et prévisualiser vos questions : gratuit.",
      paid: ["Publication de votre enquête", "Lien de partage et QR code", "Réponses illimitées pour ce sujet"],
    },
    {
      icon: BarChart3,
      title: "Interprétation",
      price: prices.interpretation,
      free: "Importer vos données, vérifier leur qualité, voir les analyses prévues : gratuit.",
      paid: ["Vos résultats, expliqués pas à pas", "Votre chapitre rédigé, à relire et à valider", "Téléchargement, et autant de recalculs que nécessaire pour ce sujet"],
    },
  ];
  return (
    <section id="prix" className="bg-slate-50 py-28">
      <div className="mx-auto max-w-5xl px-6">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-acadia-blue">Prix</p>
          <h2 className="mt-4 text-4xl font-bold text-acadia-navy lg:text-5xl">Préparez gratuitement, payez quand c&apos;est prêt.</h2>
          <p className="mt-6 text-lg leading-8 text-slate-600">Un paiement par sujet, par Mobile Money. Pas d&apos;abonnement.</p>
        </Reveal>
        <div className="mt-14 grid gap-6 md:grid-cols-2">
          {offers.map(({ icon: Icon, title, price, free, paid }, index) => (
            <Reveal key={title} delayMs={index * 100}>
              <div className="flex h-full flex-col rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-acadia-blue-50 text-acadia-blue">
                  <Icon size={22} aria-hidden />
                </span>
                <h3 className="mt-5 text-xl font-bold text-acadia-navy">{title}</h3>
                <p className="mt-1 text-3xl font-black tabular-nums text-acadia-blue">{price}</p>
                <p className="text-sm text-slate-600">pour un sujet</p>
                <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700">
                  {paid.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> {line}
                    </li>
                  ))}
                </ul>
                <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{free}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
