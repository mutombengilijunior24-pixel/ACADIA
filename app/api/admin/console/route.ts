// ACADIA — Tableau de la console : paiements à vérifier, demandes, revenus (propriétaire seulement).

import { consoleSummary } from "@/lib/server/admin/PaymentsDesk";
import { requireStaff } from "@/lib/server/admin/StaffService";
import { accessErrorResponse } from "@/lib/server/billing/AccessService";

export const runtime = "nodejs";

export async function GET() {
  const guard = await requireStaff();
  if ("response" in guard) return guard.response;
  try {
    return Response.json({ owner: guard.owner, ...(await consoleSummary(guard.owner)) }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
