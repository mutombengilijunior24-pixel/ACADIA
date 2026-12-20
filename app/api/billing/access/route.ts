// ============================================================
// ACADIA — ÉTAT D'UN ACCÈS PAYANT
//
// GET ?key=QUESTIONNAIRE|INTERPRETATION&scope=survey:<id>|journey:<id>
// Ouvert, ou fermé avec le prix, les numéros Mobile Money et les
// contacts. Sans « scope » (travail pas encore enregistré) : dit
// seulement si l'accès serait libre. Décision prise par le serveur.
// ============================================================

import { ACCESS_KEYS, parseScope, type AccessKey } from "@/lib/core/billing/access";
import { accessErrorResponse, getAccess } from "@/lib/server/billing/AccessService";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const params = new URL(request.url).searchParams;
  const key = params.get("key") as AccessKey;
  if (!ACCESS_KEYS.includes(key)) return Response.json({ error: "Service inconnu." }, { status: 400 });
  const raw = params.get("scope");
  const scope = parseScope(raw);
  if (raw && !scope) return Response.json({ error: "Travail inconnu." }, { status: 400 });
  try {
    return Response.json(await getAccess(user, key, scope), { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
