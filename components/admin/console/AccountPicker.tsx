"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";

import { buttonClass, inputClass } from "@/components/data/ui";

import { api } from "./api";

export interface PickedAccount {
  id: string;
  email: string;
  name: string;
}

/** Choisir un compte parmi ceux réellement inscrits : évite toute erreur d'orthographe dans une adresse. */
export function AccountPicker({ exclude, actionLabel, onPick }: { exclude: string[]; actionLabel: string; onPick: (account: PickedAccount) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<PickedAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ users: Array<{ id: string; email: string; firstName: string; lastName: string | null }> }>(`/api/admin/users?${new URLSearchParams({ q: q.trim() })}`);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFound(r.data.users.slice(0, 10).map((u) => ({ id: u.id, email: u.email, name: `${u.firstName} ${u.lastName ?? ""}`.trim() })));
  };
  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom ou adresse e-mail du compte" aria-label="Rechercher un compte" />
        <button type="submit" className={buttonClass.secondary} disabled={busy || q.trim().length < 2}>
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Search size={16} aria-hidden />} Chercher
        </button>
      </form>
      {error ? (
        <p className="mt-2 text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      {found?.length ? (
        <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {found.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-slate-900">{u.name}</span>
                <span className="break-all text-slate-600">{u.email}</span>
              </span>
              {exclude.includes(u.id) ? (
                <span className="text-xs font-semibold text-slate-500">Déjà dans la liste</span>
              ) : (
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => {
                    onPick(u);
                    setFound(null);
                    setQ("");
                  }}
                >
                  {actionLabel}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : found ? (
        <p className="mt-2 text-sm text-slate-700">Aucun compte trouvé. La personne doit d&apos;abord créer son compte sur ACADIA.</p>
      ) : null}
    </div>
  );
}
