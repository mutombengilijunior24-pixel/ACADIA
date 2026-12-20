// ============================================================
// ACADIA — DEMANDES DES ÉTUDIANTS À L'ÉQUIPE
//
// Correction d'un sujet payé, réouverture des questions d'une enquête
// qui a déjà des réponses, problème de paiement, autre. Accepter une
// demande applique réellement la correction (sujet ou questions).
// ============================================================

import { formatScope, parseScope, REQUEST_LABELS, UNLOCK_HOURS, type RequestKind, type SupportRequestInput } from "@/lib/core/billing/access";
import { logAudit } from "@/lib/server/audit/AuditLog";
import { AccessError, notify } from "@/lib/server/billing/AccessService";
import { prisma } from "@/lib/server/db/prisma";

const MAX_OPEN = 5;

async function assertOwner(userId: string, scopeValue: string): Promise<void> {
  const scope = parseScope(scopeValue)!;
  const row =
    scope.kind === "survey"
      ? await prisma.survey.findUnique({ where: { id: scope.id }, select: { ownerId: true } })
      : scope.kind === "journey"
        ? await prisma.journeySession.findUnique({ where: { id: scope.id }, select: { ownerId: true } })
        : await prisma.researchProject.findUnique({ where: { id: scope.id }, select: { ownerId: true } });
  if (!row || row.ownerId !== userId) throw new AccessError("not_found", "Travail introuvable.");
}

export async function createRequest(userId: string, input: SupportRequestInput): Promise<void> {
  if (input.scope) await assertOwner(userId, input.scope);
  if ((await prisma.supportRequest.count({ where: { userId, status: "open" } })) >= MAX_OPEN) throw new AccessError("invalid_state", `Vous avez déjà ${MAX_OPEN} demandes en attente : l'équipe vous répondra bientôt.`);
  const row = await prisma.supportRequest.create({ data: { userId, kind: input.kind, scope: input.scope, entitlementKey: input.key, message: input.message, proposedSubject: input.proposedSubject } });
  await logAudit({ actorId: userId, action: "SUPPORT_REQUEST_CREATED", entityType: "SupportRequest", entityId: row.id, metadata: { kind: input.kind } });
}

export interface RequestRow {
  id: string;
  kind: RequestKind;
  kindLabel: string;
  message: string;
  proposedSubject: string | null;
  currentSubject: string | null;
  status: string;
  answer: string | null;
  createdAt: string;
  handledAt: string | null;
  student: { name: string; email: string };
}

export async function listRequests(status: "open" | "handled"): Promise<RequestRow[]> {
  const rows = await prisma.supportRequest.findMany({ where: status === "open" ? { status: "open" } : { status: { not: "open" } }, orderBy: { createdAt: status === "open" ? "asc" : "desc" }, take: 200, include: { user: { select: { firstName: true, lastName: true, email: true } } } });
  const rights = await prisma.entitlement.findMany({ where: { userId: { in: rows.map((r) => r.userId) }, status: "active", subject: { not: null } }, select: { userId: true, projectId: true, subject: true } });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as RequestKind,
    kindLabel: REQUEST_LABELS[r.kind as RequestKind] ?? r.kind,
    message: r.message,
    proposedSubject: r.proposedSubject,
    currentSubject: rights.find((e) => e.userId === r.userId && e.projectId === r.scope)?.subject ?? null,
    status: r.status,
    answer: r.answer,
    createdAt: r.createdAt.toISOString(),
    handledAt: r.handledAt?.toISOString() ?? null,
    student: { name: `${r.user.firstName} ${r.user.lastName ?? ""}`.trim(), email: r.user.email },
  }));
}

export interface MyRequest {
  id: string;
  kindLabel: string;
  status: string;
  answer: string | null;
  createdAt: string;
}

export async function listMyRequests(userId: string): Promise<MyRequest[]> {
  const rows = await prisma.supportRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 10 });
  return rows.map((r) => ({ id: r.id, kindLabel: REQUEST_LABELS[r.kind as RequestKind] ?? r.kind, status: r.status, answer: r.answer, createdAt: r.createdAt.toISOString() }));
}

export async function handleRequest(adminId: string, id: string, decision: "accept" | "refuse", answer: string): Promise<void> {
  const request = await prisma.supportRequest.findUnique({ where: { id } });
  if (!request) throw new AccessError("not_found", "Demande introuvable.");
  if (request.userId === adminId) throw new AccessError("forbidden", "Vous ne pouvez pas traiter votre propre demande.");
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.supportRequest.updateMany({ where: { id, status: "open" }, data: { status: decision === "accept" ? "accepted" : "refused", answer: answer || null, handledById: adminId, handledAt: new Date() } });
    if (!count) throw new AccessError("invalid_state", "Cette demande a déjà été traitée.");
    const scope = parseScope(request.scope);
    if (decision !== "accept" || !scope) return;
    const where = { userId: request.userId, projectId: formatScope(scope), status: "active" };
    if (request.kind === "subject" && request.proposedSubject) {
      // Le nouveau sujet remplace l'ancien pour tous les droits de ce travail.
      await tx.entitlement.updateMany({ where, data: { subject: request.proposedSubject } });
      if (scope.kind === "survey") await tx.survey.updateMany({ where: { id: scope.id, ownerId: request.userId }, data: { title: request.proposedSubject } });
    }
    if (request.kind === "questions") await tx.entitlement.updateMany({ where, data: { unlockedUntil: new Date(Date.now() + UNLOCK_HOURS * 3_600_000) } });
  });
  await logAudit({ actorId: adminId, action: "SUPPORT_REQUEST_HANDLED", entityType: "SupportRequest", entityId: id, metadata: { kind: request.kind, decision } });
  const label = REQUEST_LABELS[request.kind as RequestKind] ?? "Votre demande";
  await notify(request.userId, "request_answered", decision === "accept" ? "Demande acceptée" : "Demande refusée", `${label}.${answer ? ` ${answer}` : ""}`);
}
