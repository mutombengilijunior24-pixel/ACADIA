"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Pill, type Tone } from "@/components/data/ui";
import { ACCESS_LABELS, formatUsd } from "@/lib/core/billing/access";
import type { MyRequest } from "@/lib/server/admin/SupportService";
import type { MyPayment } from "@/lib/server/billing/AccessService";

const PAYMENT: Record<MyPayment["status"], { label: string; tone: Tone }> = {
  a_verifier: { label: "En vérification", tone: "yellow" },
  confirme: { label: "Confirmé", tone: "green" },
  refuse: { label: "À corriger", tone: "red" },
  annule: { label: "Annulé", tone: "neutral" },
};
const REQUEST: Record<string, { label: string; tone: Tone }> = { open: { label: "En attente de réponse", tone: "yellow" }, accepted: { label: "Acceptée", tone: "green" }, refused: { label: "Refusée", tone: "red" } };
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Africa/Lubumbashi", day: "numeric", month: "long" });

/** Paiements de l'étudiant et réponses à ses demandes. Rien n'est affiché s'il n'y en a pas. */
export default function MyPayments() {
  const [data, setData] = useState<{ payments: MyPayment[]; requests: MyRequest[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/billing/payments", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => !cancelled && d && setData(d))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  if (!data || (!data.payments.length && !data.requests.length)) return null;
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold text-acadia-navy">Mes paiements et demandes</h2>
      <ul className="divide-y divide-slate-100 rounded-3xl border border-slate-200 bg-white px-5 shadow-sm">
        {data.payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">
                {ACCESS_LABELS[p.key]?.title ?? "Paiement"} · {formatUsd(p.amountUsd)}
              </p>
              {p.subject ? <p className="text-slate-600">{p.subject}</p> : null}
              {(p.status === "refuse" || p.status === "annule") && p.reason ? <p className="mt-1 text-rose-700">{p.reason}</p> : null}
            </div>
            <span className="flex items-center gap-3">
              <Pill tone={PAYMENT[p.status].tone}>{PAYMENT[p.status].label}</Pill>
              {p.href ? (
                <Link href={p.href} className="font-semibold text-acadia-blue hover:underline">
                  Ouvrir
                </Link>
              ) : null}
            </span>
          </li>
        ))}
        {data.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">
                Demande : {r.kindLabel} <span className="font-normal text-slate-500">({day(r.createdAt)})</span>
              </p>
              {r.answer ? <p className="text-slate-700">{r.answer}</p> : null}
            </div>
            <Pill tone={REQUEST[r.status]?.tone ?? "neutral"}>{REQUEST[r.status]?.label ?? r.status}</Pill>
          </li>
        ))}
      </ul>
    </section>
  );
}
