// ============================================================
// ACADIA — DÉCLARATION D'UN PAIEMENT MOBILE MONEY
//
// L'étudiant indique le numéro crédité, son numéro d'envoi et le numéro
// de transaction du SMS. Montant et sujet viennent du serveur. Rien
// n'est ouvert tant qu'un administrateur n'a pas confirmé.
// ============================================================

import { accessDeclarationSchema } from "@/lib/core/billing/access";
import { accessErrorResponse, declareAccessPayment } from "@/lib/server/billing/AccessService";
import { rateLimitKey, rateLimiter } from "@/lib/server/security/RateLimiter";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!rateLimiter.check(rateLimitKey("access-declare", user.id), 10, 60 * 60 * 1000).allowed) return Response.json({ error: "Trop de tentatives : réessayez dans quelques minutes." }, { status: 429 });
  const parsed = accessDeclarationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Déclaration incomplète." }, { status: 400 });
  try {
    return Response.json(await declareAccessPayment(user, parsed.data), { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
