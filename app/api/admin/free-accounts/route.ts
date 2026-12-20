// ACADIA — Comptes gratuits à vie (propriétaire uniquement) : effet immédiat.

import { z } from "zod";

import { requireAdmin } from "@/lib/server/admin/adminAuth";
import { accessErrorResponse, grantFreeAccount, listFreeAccounts, revokeFreeAccount } from "@/lib/server/billing/AccessService";

export const runtime = "nodejs";

export async function GET() {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  try {
    return Response.json({ accounts: await listFreeAccounts() }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  const parsed = z.object({ userId: z.string().min(1).max(64) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choisissez un compte." }, { status: 400 });
  try {
    await grantFreeAccount(guard.user.id, parsed.data.userId);
    return Response.json({ accounts: await listFreeAccounts() }, { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  try {
    await revokeFreeAccount(guard.user.id, new URL(request.url).searchParams.get("userId") ?? "");
    return Response.json({ accounts: await listFreeAccounts() }, { status: 200 });
  } catch (error) {
    return accessErrorResponse(error);
  }
}
