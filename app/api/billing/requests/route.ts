// ACADIA — Demande d'un étudiant à l'équipe (sujet à corriger, questions à rouvrir, paiement, autre).

import { supportRequestSchema } from "@/lib/core/billing/access";
import { accessErrorResponse } from "@/lib/server/billing/AccessService";
import { createRequest } from "@/lib/server/admin/SupportService";
import { rateLimitKey, rateLimiter } from "@/lib/server/security/RateLimiter";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!rateLimiter.check(rateLimitKey("support-request", user.id), 10, 60 * 60 * 1000).allowed) return Response.json({ error: "Trop de demandes : réessayez plus tard." }, { status: 429 });
  const parsed = supportRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Demande incomplète." }, { status: 400 });
  try {
    await createRequest(user.id, parsed.data);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
