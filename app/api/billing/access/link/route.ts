// ============================================================
// ACADIA — UTILISER UNE INTERPRÉTATION DÉJÀ PAYÉE
//
// Un paiement couvre un sujet : l'interprétation dans la page de
// l'enquête ET celle du parcours guidé, si elles portent sur ce sujet.
// ============================================================

import { z } from "zod";

import { parseScope } from "@/lib/core/billing/access";
import { accessErrorResponse, linkAccess } from "@/lib/server/billing/AccessService";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";

const schema = z.object({ scope: z.string() });

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  const scope = parsed.success ? parseScope(parsed.data.scope) : null;
  if (!scope) return Response.json({ error: "Travail inconnu." }, { status: 400 });
  try {
    return Response.json(await linkAccess(user, scope), { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
