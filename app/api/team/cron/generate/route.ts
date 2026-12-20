import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { getOrgContext } from "@/lib/team/context";
import { getDb } from "@/lib/team/db";
import { errorResponse } from "@/lib/team/http";
import { generateTasksForEveryone } from "@/lib/team/services/tasks";

/**
 * Génération quotidienne pour toute l'équipe, appelée par un planificateur
 * (ex. Vercel Cron) avec `Authorization: Bearer <CRON_SECRET>`.
 * Idempotente : peut être appelée plusieurs fois par jour sans doublon.
 * Sans planificateur, la génération a aussi lieu à l'ouverture de « Aujourd'hui ».
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const authorized =
    !!secret && provided.length === secret.length && timingSafeEqual(Buffer.from(provided), Buffer.from(secret));
  if (!authorized) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });

  try {
    const db = getDb();
    const org = await getOrgContext(db);
    const tasks = await generateTasksForEveryone(db, org, null);
    return NextResponse.json({ ...tasks, kpis: await refreshAcadiaKpis(db, org, { force: true }) });
  } catch (error) {
    return errorResponse(error);
  }
}
