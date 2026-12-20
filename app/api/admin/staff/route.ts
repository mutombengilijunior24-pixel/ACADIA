// ACADIA — Administrateurs de compte et contacts d'urgence (propriétaire uniquement).

import { z } from "zod";

import { contactPhoneSchema } from "@/lib/core/billing/access";
import { requireAdmin } from "@/lib/server/admin/adminAuth";
import { listStaff, removeStaff, saveStaff } from "@/lib/server/admin/StaffService";
import { accessErrorResponse } from "@/lib/server/billing/AccessService";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  try {
    return Response.json({ staff: await listStaff() }, { status: 200, headers: noStore });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

const schema = z.object({ userId: z.string().min(1).max(64), displayName: z.string().trim().min(2, "Nom affiché requis.").max(80), phone: contactPhoneSchema, showAsContact: z.boolean(), active: z.boolean() });

export async function PUT(request: Request) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Informations invalides." }, { status: 400 });
  try {
    await saveStaff(guard.user.id, parsed.data);
    return Response.json({ staff: await listStaff() }, { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  try {
    await removeStaff(guard.user.id, new URL(request.url).searchParams.get("userId") ?? "");
    return Response.json({ staff: await listStaff() }, { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
