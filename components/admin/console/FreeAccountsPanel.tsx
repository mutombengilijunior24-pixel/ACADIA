"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { buttonClass, Notice, Section } from "@/components/data/ui";
import type { FreeAccountRow } from "@/lib/server/billing/AccessService";

import { AccountPicker } from "./AccountPicker";
import { api, when, type ApiResult } from "./api";

export default function FreeAccountsPanel() {
  const [accounts, setAccounts] = useState<FreeAccountRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apply = (r: ApiResult<{ accounts: FreeAccountRow[] }>) => {
    setError(r.ok ? null : r.error);
    if (r.ok) setAccounts(r.data.accounts);
  };
  useEffect(() => {
    let cancelled = false;
    void api<{ accounts: FreeAccountRow[] }>("/api/admin/free-accounts").then((r) => !cancelled && apply(r));
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <Section title="Comptes gratuits à vie" description="Ces comptes publient et interprètent sans payer, sur tous leurs sujets. L'ajout et le retrait prennent effet tout de suite. Votre compte de propriétaire est déjà gratuit.">
      {error ? (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      <div className="mb-5">
        <AccountPicker
          exclude={(accounts ?? []).map((a) => a.userId)}
          actionLabel="Rendre gratuit à vie"
          onPick={async (a) => apply(await api("/api/admin/free-accounts", { method: "POST", body: { userId: a.id } }))}
        />
      </div>
      {accounts === null && !error ? (
        <p className="flex items-center gap-2 text-sm text-slate-700" role="status">
          <Loader2 size={18} className="animate-spin text-indigo-600" aria-hidden /> Chargement…
        </p>
      ) : accounts?.length ? (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
          {accounts.map((a) => (
            <li key={a.userId} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div className="min-w-0">
                <p className="font-bold text-slate-900">{a.name}</p>
                <p className="break-all text-slate-600">
                  {a.email} · depuis le {when(a.grantedAt)}
                </p>
              </div>
              <button type="button" className={buttonClass.secondary} onClick={async () => apply(await api(`/api/admin/free-accounts?userId=${encodeURIComponent(a.userId)}`, { method: "DELETE" }))}>
                Retirer la gratuité
              </button>
            </li>
          ))}
        </ul>
      ) : accounts ? (
        <p className="text-sm text-slate-600">Aucun compte gratuit pour l&apos;instant. Cherchez un compte ci-dessus pour l&apos;ajouter.</p>
      ) : null}
    </Section>
  );
}
