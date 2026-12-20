/** Appel JSON de la console : renvoie les données ou un message d'erreur lisible, jamais une exception. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

export async function api<T>(url: string, init?: { method: string; body?: unknown }): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      method: init?.method ?? "GET",
      ...(init?.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return res.ok ? { ok: true, data } : { ok: false, error: data.error ?? "Action impossible." };
  } catch {
    return { ok: false, error: "Connexion au serveur impossible." };
  }
}

export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Africa/Lubumbashi", dateStyle: "short", timeStyle: "short" }) : "—");
