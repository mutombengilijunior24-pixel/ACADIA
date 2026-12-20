import { readAcadiaFacts } from "@/lib/server/team/acadiaFacts";
import { syncAcadiaKpis, type SyncResult } from "@/lib/team/acadia";
import type { OrgContext } from "@/lib/team/context";
import type { Db } from "@/lib/team/db";

const EVERY_MS = 5 * 60_000;
const state = globalThis as unknown as { acadiaKpiSync?: { at: number; running: Promise<SyncResult | null> | null } };

/**
 * Relève les chiffres réels d'ACADIA avant d'afficher une page du Team OS.
 * Au plus une fois toutes les cinq minutes par processus, sauf `force`.
 * Une panne de la relève n'empêche jamais la page de s'ouvrir : les derniers chiffres restent affichés.
 */
export async function refreshAcadiaKpis(db: Db, org: OrgContext, options: { force?: boolean } = {}): Promise<SyncResult | null> {
  const sync = (state.acadiaKpiSync ??= { at: 0, running: null });
  if (sync.running) return sync.running;
  if (!options.force && Date.now() - sync.at < EVERY_MS) return null;

  sync.running = (async () => {
    try {
      const result = await syncAcadiaKpis(db, await readAcadiaFacts(org.timezone), org.today);
      sync.at = Date.now();
      return result;
    } catch (error) {
      console.error("[team-os] relève des chiffres ACADIA impossible", error);
      // Nouvel essai dans une minute, pas à chaque page.
      sync.at = Date.now() - EVERY_MS + 60_000;
      return null;
    } finally {
      sync.running = null;
    }
  })();
  return sync.running;
}
