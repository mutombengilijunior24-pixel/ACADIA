// ACADIA — Prix affichés à tous (accueil). Lecture seule, sans connexion ; aucune donnée personnelle.

import { DEFAULT_BILLING_SETTINGS, formatDue } from "@/lib/core/billing/access";
import { getBillingSettings } from "@/lib/server/billing/AccessService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getBillingSettings().catch(() => DEFAULT_BILLING_SETTINGS);
  return Response.json({ active: s.active, questionnaire: formatDue(s.questionnaireUsd, s), interpretation: formatDue(s.interpretationUsd, s) }, { status: 200, headers: { "Cache-Control": "public, max-age=60" } });
}
