// ACADIA — Prix, taux, délai et interrupteur du paiement (propriétaire uniquement).

import { billingSettingsSchema } from "@/lib/core/billing/access";
import { requireAdmin } from "@/lib/server/admin/adminAuth";
import { accessErrorResponse, getBillingSettings, setBillingSettings } from "@/lib/server/billing/AccessService";
import { getMomoAccounts } from "@/lib/server/stages/StageService";

export const runtime = "nodejs";

export async function GET() {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  try {
    return Response.json({ settings: await getBillingSettings() }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  const parsed = billingSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Réglages invalides : vérifiez les prix, le taux et le délai." }, { status: 400 });
  try {
    // Sans numéro affiché, l'étudiant serait bloqué sans pouvoir payer.
    if (parsed.data.active && !(await getMomoAccounts()).some((m) => m.active)) return Response.json({ error: "Ajoutez d'abord au moins un numéro Mobile Money affiché : sans lui, les étudiants ne pourraient pas payer." }, { status: 409 });
    if (parsed.data.currency !== "usd" && !parsed.data.cdfPerUsd) return Response.json({ error: "Indiquez le taux du franc pour afficher le montant en francs." }, { status: 400 });
    return Response.json(await setBillingSettings(guard.user.id, parsed.data), { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
