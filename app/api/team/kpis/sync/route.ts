import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { conflict } from "@/lib/team/errors";
import { teamHandler } from "@/lib/team/http";

const WAIT_MS = 10_000;
let last = 0;

/** POST : relève immédiatement les chiffres réels d'ACADIA (une fois toutes les dix secondes au plus). */
export const POST = teamHandler(async ({ db, session }) => {
  if (Date.now() - last < WAIT_MS) return { written: 0, removed: 0 };
  last = Date.now();
  const result = await refreshAcadiaKpis(db, session.org, { force: true });
  if (!result) throw conflict("Le relevé des chiffres a échoué. Réessayez dans une minute.");
  return result;
});
