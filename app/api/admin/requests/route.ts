// ACADIA — Demandes des étudiants : liste et décision (propriétaire et administrateurs de compte).

import { z } from "zod";

import { handleRequest, listRequests } from "@/lib/server/admin/SupportService";
import { requireStaff } from "@/lib/server/admin/StaffService";
import { accessErrorResponse } from "@/lib/server/billing/AccessService";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const guard = await requireStaff();
  if ("response" in guard) return guard.response;
  const status = new URL(request.url).searchParams.get("status") === "handled" ? "handled" : "open";
  try {
    return Response.json({ requests: await listRequests(status) }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

const schema = z
  .object({ id: z.string().min(1).max(64), decision: z.enum(["accept", "refuse"]), answer: z.string().trim().max(500).default("") })
  .refine((v) => v.decision === "accept" || v.answer.length >= 5, "Écrivez pourquoi : l'étudiant le verra.");

export async function POST(request: Request) {
  const guard = await requireStaff();
  if ("response" in guard) return guard.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Décision invalide." }, { status: 400 });
  try {
    await handleRequest(guard.user.id, parsed.data.id, parsed.data.decision, parsed.data.answer);
    return Response.json({ ok: true }, { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
