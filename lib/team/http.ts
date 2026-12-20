import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { Prisma } from "@/lib/generated/team/client";
import { getSession, type ActiveSession } from "@/lib/team/auth";
import { getDb, type Db } from "@/lib/team/db";
import { TeamError, forbidden, invalid, unauthorized } from "@/lib/team/errors";

/**
 * Enveloppe commune des Route Handlers /api/team/* :
 * - session obligatoire (vérifiée côté serveur à chaque requête) ;
 * - contrôle d'origine sur les mutations (défense CSRF en plus des cookies SameSite=Lax) ;
 * - traduction homogène des erreurs (jamais de fuite d'erreur interne).
 */

type HandlerContext<P> = { request: Request; session: ActiveSession; db: Db; params: P };

export function teamHandler<P extends Record<string, string> = Record<string, string>>(
  handler: (context: HandlerContext<P>) => Promise<unknown>,
) {
  return async (request: Request, context: { params: Promise<P> }) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);

      const session = await getSession();
      if (session.status === "not_configured") throw new TeamError("NOT_CONFIGURED", "Team OS non configuré.");
      if (session.status !== "ok") throw session.status === "not_member" ? forbidden("Accès réservé à l'équipe ACADIA.") : unauthorized();

      const params = await context.params;
      const result = await handler({ request, session, db: getDb(), params });
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw invalid("Corps de requête JSON invalide.");
  }
}

function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw forbidden("Origine non autorisée.");
  } catch (error) {
    if (error instanceof TeamError) throw error;
    throw forbidden("Origine non autorisée.");
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof TeamError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: error.issues[0]?.message ?? "Données invalides.", code: "VALIDATION", issues: error.issues },
      { status: 400 },
    );
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return NextResponse.json({ error: "Cet élément existe déjà.", code: "CONFLICT" }, { status: 409 });
  }
  console.error("[team-os]", error);
  return NextResponse.json({ error: "Erreur interne.", code: "INTERNAL" }, { status: 500 });
}

export function searchParam(request: Request, name: string): string | undefined {
  return new URL(request.url).searchParams.get(name) ?? undefined;
}
