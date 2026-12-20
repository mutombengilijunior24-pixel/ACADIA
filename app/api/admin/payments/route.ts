// ============================================================
// ACADIA — PAIEMENTS À VÉRIFIER (propriétaire et administrateurs de compte)
// GET ?status=a_verifier|confirme|refuse&q=… ; POST : confirmer / refuser / annuler.
// ============================================================

import { z } from "zod";

import { decide, DESK_FILTERS, listDesk } from "@/lib/server/admin/PaymentsDesk";
import { requireStaff } from "@/lib/server/admin/StaffService";
import { accessErrorResponse } from "@/lib/server/billing/AccessService";
import { StageError, stageErrorResponse } from "@/lib/server/stages/StageService";

export const runtime = "nodejs";

const querySchema = z.object({ status: z.enum(DESK_FILTERS).default("a_verifier"), q: z.string().trim().max(100).default("") });

export async function GET(request: Request) {
  const guard = await requireStaff();
  if ("response" in guard) return guard.response;
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return Response.json({ error: "Paramètres invalides." }, { status: 400 });
  try {
    return Response.json({ owner: guard.owner, payments: await listDesk(parsed.data.status, parsed.data.q) }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

const decisionSchema = z
  .object({ kind: z.enum(["acadia", "stage"]), id: z.string().min(1).max(64), action: z.enum(["confirm", "reject", "cancel"]), reason: z.string().trim().max(300).default("") })
  .refine((v) => v.action === "confirm" || v.kind === "stage" || v.reason.length >= 5, "Écrivez le motif : l'étudiant le verra.");

export async function POST(request: Request) {
  const guard = await requireStaff();
  if ("response" in guard) return guard.response;
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Décision invalide." }, { status: 400 });
  try {
    const { kind, id, action, reason } = parsed.data;
    await decide({ id: guard.user.id, owner: guard.owner }, kind, id, action, reason);
    return Response.json({ ok: true }, { status: 200 });
  } catch (error) {
    return error instanceof StageError ? stageErrorResponse(error) : accessErrorResponse(error);
  }
}
