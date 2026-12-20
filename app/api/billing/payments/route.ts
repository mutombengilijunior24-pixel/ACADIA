// ACADIA — Mes paiements déclarés et mes demandes à l'équipe (étudiant connecté).

import { accessErrorResponse, listMyPayments } from "@/lib/server/billing/AccessService";
import { listMyRequests } from "@/lib/server/admin/SupportService";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  try {
    const [payments, requests] = await Promise.all([listMyPayments(user.id), listMyRequests(user.id)]);
    return Response.json({ payments, requests }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
