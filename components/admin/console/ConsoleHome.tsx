"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { buttonClass, Metric, Notice, Section } from "@/components/data/ui";
import { formatUsd } from "@/lib/core/billing/access";

import { api } from "./api";

interface Summary {
  owner: boolean;
  toVerify: number;
  openRequests: number;
  revenue: null | {
    todayUsd: number;
    monthUsd: number;
    totalUsd: number;
    users: number;
    byService: Array<{ service: string; count: number; usd: number }>;
    todayByAdmin: Array<{ name: string; count: number; usd: number }>;
  };
}

export default function ConsoleHome() {
  const [state, setState] = useState<{ data: Summary | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    let cancelled = false;
    void api<Summary>("/api/admin/console").then((r) => !cancelled && setState(r.ok ? { data: r.data, error: null } : { data: null, error: r.error }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.error) return <Notice tone="error">{state.error}</Notice>;
  if (!state.data)
    return (
      <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
        <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
      </p>
    );
  const { toVerify, openRequests, revenue } = state.data;
  return (
    <div className="space-y-5">
      <Section title="À traiter" description="Les étudiants attendent votre réponse pour continuer.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4">
            <Metric label="Paiements à vérifier" value={toVerify} tone={toVerify ? "warn" : undefined} />
            <Link href="/dashboard/admin/payments" className={toVerify ? buttonClass.primary : buttonClass.secondary}>
              Ouvrir
            </Link>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4">
            <Metric label="Demandes ouvertes" value={openRequests} tone={openRequests ? "warn" : undefined} />
            <Link href="/dashboard/admin/requests" className={openRequests ? buttonClass.primary : buttonClass.secondary}>
              Ouvrir
            </Link>
          </div>
        </div>
      </Section>
      {revenue ? (
        <Section title="Encaissements confirmés" description="Questionnaires, interprétations et stages, à l'heure de la RDC.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric label="Aujourd'hui" value={formatUsd(revenue.todayUsd)} />
            <Metric label="Ce mois" value={formatUsd(revenue.monthUsd)} />
            <Metric label="Depuis le début" value={formatUsd(revenue.totalUsd)} />
            <Metric label="Comptes inscrits" value={revenue.users} />
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Breakdown title="Par service" rows={revenue.byService.map((r) => ({ name: r.service, count: r.count, usd: r.usd }))} empty="Aucun encaissement pour l'instant." />
            <Breakdown
              title="Confirmés aujourd'hui, par administrateur"
              rows={revenue.todayByAdmin}
              empty="Aucune confirmation aujourd'hui."
              note="Comparez ces montants à ceux reçus sur vos téléphones Mobile Money."
            />
          </div>
        </Section>
      ) : null}
    </div>
  );
}

function Breakdown({ title, rows, empty, note }: { title: string; rows: Array<{ name: string; count: number; usd: number }>; empty: string; note?: string }) {
  return (
    <div>
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.name} className="flex justify-between gap-3 py-2">
              <span className="text-slate-700">
                {r.name} <span className="text-slate-500">({r.count})</span>
              </span>
              <span className="font-semibold tabular-nums text-slate-900">{formatUsd(r.usd)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600">{empty}</p>
      )}
      {note ? <p className="mt-2 text-xs text-slate-600">{note}</p> : null}
    </div>
  );
}
