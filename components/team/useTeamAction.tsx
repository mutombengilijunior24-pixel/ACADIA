"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

/**
 * Appel d'une route /api/team/* puis rafraîchissement des Server Components.
 * Les erreurs serveur (validation, permission) sont exposées telles quelles.
 */
export function useTeamAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();

  const run = useCallback(
    async <T = unknown>(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const response = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError(typeof data?.error === "string" ? data.error : "Une erreur est survenue.");
          return null;
        }
        startTransition(() => router.refresh());
        return data as T;
      } catch {
        setError("Connexion impossible. Vérifiez votre réseau.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [router],
  );

  return { run, error, setError, pending: busy || refreshing };
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-2 text-sm font-medium text-red-600">
      {error}
    </p>
  );
}
