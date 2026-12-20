"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AccessKey, AccessState } from "@/lib/core/billing/access";

export interface AccessQuery {
  /** « loading » tant que le serveur n'a pas répondu : rien n'est montré comme ouvert avant sa réponse. */
  status: "loading" | "ready" | "error";
  state: AccessState | null;
  error: string | null;
  refresh: () => Promise<void>;
  apply: (state: AccessState) => void;
}

/** Interroge le serveur sur un accès payant. `enabled: false` évite la requête (démonstration, étape non atteinte). */
export function useAccess(key: AccessKey, scope: string | null, enabled = true, /** Change pour redemander l'état (ex. après un enregistrement). */ token = ""): AccessQuery {
  const [result, setResult] = useState<{ for: string; state: AccessState | null; error: string | null } | null>(null);
  const query = `${key}|${scope ?? ""}`;
  const latest = useRef(query);

  const refresh = useCallback(async () => {
    latest.current = query;
    try {
      const params = new URLSearchParams({ key, ...(scope ? { scope } : {}) });
      const res = await fetch(`/api/billing/access?${params}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as AccessState & { error?: string };
      if (latest.current !== query) return;
      setResult(res.ok ? { for: query, state: data, error: null } : { for: query, state: null, error: data.error ?? "Vérification de votre accès impossible." });
    } catch {
      if (latest.current === query) setResult({ for: query, state: null, error: "Connexion au serveur impossible." });
    }
  }, [key, scope, query]);

  useEffect(() => {
    if (!enabled) return;
    // Requête réseau au montage et à chaque changement de travail.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [enabled, refresh, token]);

  // Paiement déclaré : l'écran s'ouvre de lui-même après la confirmation d'un administrateur.
  const current = result?.for === query ? result : null;
  const waiting = current?.state?.offer?.declaration?.status === "a_verifier";
  useEffect(() => {
    if (!enabled || !waiting) return;
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [enabled, waiting, refresh]);

  const apply = useCallback((state: AccessState) => setResult({ for: query, state, error: null }), [query]);
  return { status: !current ? "loading" : current.state ? "ready" : "error", state: current?.state ?? null, error: current?.error ?? null, refresh, apply };
}
