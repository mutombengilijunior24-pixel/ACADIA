// ============================================================
// ACADIA — GUICHET DES PAIEMENTS (administration)
//
// Une seule liste pour les paiements déclarés d'ACADIA (questionnaire,
// interprétation) et de MNJ Stage Connect. La décision est déléguée au
// service propriétaire de chaque dossier : aucune règle dupliquée ici.
// ============================================================

import type { Prisma } from "@prisma/client";

import { isPaid, optionsLabel, optionsTotal, paidOptions } from "@/lib/core/stages/catalog";
import { dayKey } from "@/lib/core/stages/workflow";
import { AccessError, cancelPayment, confirmPayment, MANUAL_PROVIDER, rejectPayment, type DecisionActor } from "@/lib/server/billing/AccessService";
import { prisma } from "@/lib/server/db/prisma";
import { adminUpdate } from "@/lib/server/stages/StageService";

export const DESK_FILTERS = ["a_verifier", "confirme", "refuse"] as const;
export type DeskFilter = (typeof DESK_FILTERS)[number];

export interface DeskPayment {
  kind: "acadia" | "stage";
  id: string;
  service: string;
  subject: string | null;
  student: { name: string; email: string };
  amountUsd: number;
  amountCdf: number | null;
  operator: string | null;
  number: string | null;
  senderPhone: string | null;
  transactionId: string | null;
  declaredAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  reason: string | null;
  status: "a_verifier" | "confirme" | "refuse" | "annule";
}

const PAYMENT_STATUS: Record<DeskFilter, string[]> = { a_verifier: ["processing"], confirme: ["succeeded"], refuse: ["failed", "cancelled"] };
const STAGE_STATUS: Record<DeskFilter, string[]> = { a_verifier: ["a_verifier"], confirme: ["paye_momo"], refuse: ["echoue"] };
const SERVICE: Record<string, string> = { QUESTIONNAIRE: "Questionnaire", INTERPRETATION: "Interprétation" };
const MAX_ROWS = 200;

const fullName = (u: { firstName: string; lastName: string | null } | undefined) => (u ? `${u.firstName} ${u.lastName ?? ""}`.trim() : "Compte supprimé");
const options = (json: string | null): string[] => {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

export async function listDesk(filter: DeskFilter, q: string): Promise<DeskPayment[]> {
  const term = q.trim();
  const users = term ? (await prisma.user.findMany({ where: { OR: [{ email: { contains: term, mode: "insensitive" } }, { firstName: { contains: term, mode: "insensitive" } }, { lastName: { contains: term, mode: "insensitive" } }] }, select: { id: true }, take: 500 })).map((u) => u.id) : null;
  const where: Prisma.PaymentWhereInput = { provider: MANUAL_PROVIDER, status: { in: PAYMENT_STATUS[filter] } };
  const stageWhere: Prisma.StageApplicationWhereInput = { paymentStatus: { in: STAGE_STATUS[filter] }, payDeclaredAt: { not: null } };
  if (users) {
    const digits = term.replace(/\D/g, "");
    const phone = digits.length >= 6 ? digits.slice(-9) : null;
    where.OR = [{ userId: { in: users } }, { transactionId: { contains: term.toUpperCase() } }, { subject: { contains: term, mode: "insensitive" } }, ...(phone ? [{ senderPhone: { contains: phone } }] : [])];
    stageWhere.OR = [{ userId: { in: users } }, { payTransactionId: { contains: term.toUpperCase() } }, ...(phone ? [{ paySenderPhone: { contains: phone } }] : [])];
  }
  // À vérifier : le plus ancien d'abord (l'étudiant qui attend depuis le plus longtemps).
  const direction = filter === "a_verifier" ? ("asc" as const) : ("desc" as const);
  const [payments, stages] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { declaredAt: direction }, take: MAX_ROWS }),
    prisma.stageApplication.findMany({ where: stageWhere, orderBy: { payDeclaredAt: direction }, take: MAX_ROWS }),
  ]);
  const ids = [...new Set([...payments.flatMap((p) => [p.userId, p.decidedById]), ...stages.map((s) => s.userId)].filter((v): v is string => !!v))];
  const people = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } })).map((u) => [u.id, u]));
  const student = (id: string | null) => ({ name: fullName(id ? people.get(id) : undefined), email: (id && people.get(id)?.email) || "" });

  const rows: DeskPayment[] = [
    ...payments.map((p): DeskPayment => ({
      kind: "acadia",
      id: p.id,
      service: SERVICE[p.entitlementKey] ?? p.entitlementKey,
      subject: p.subject,
      student: student(p.userId),
      amountUsd: Number(p.amountUsd.toString()),
      amountCdf: p.amountCdf,
      operator: p.creditedOperator,
      number: p.creditedNumber,
      senderPhone: p.senderPhone,
      transactionId: p.transactionId,
      declaredAt: p.declaredAt?.toISOString() ?? null,
      decidedAt: p.decidedAt?.toISOString() ?? null,
      decidedBy: p.decidedById ? fullName(people.get(p.decidedById)) : null,
      reason: p.failureReason,
      status: p.status === "succeeded" ? "confirme" : p.status === "processing" ? "a_verifier" : p.status === "cancelled" ? "annule" : "refuse",
    })),
    ...stages.map((s): DeskPayment => ({
      kind: "stage",
      id: s.id,
      service: "Stage",
      subject: optionsLabel(options(s.packOptions)) || null,
      student: student(s.userId),
      amountUsd: optionsTotal(options(s.packOptions)),
      amountCdf: null,
      operator: s.paymentMethod,
      number: s.payAccount,
      senderPhone: s.paySenderPhone,
      transactionId: s.payTransactionId,
      declaredAt: s.payDeclaredAt?.toISOString() ?? null,
      decidedAt: s.paidAt?.toISOString() ?? null,
      decidedBy: null,
      reason: null,
      status: filter,
    })),
  ];
  const time = (r: DeskPayment) => Date.parse(r.declaredAt ?? "") || 0;
  return rows.sort((a, b) => (filter === "a_verifier" ? time(a) - time(b) : time(b) - time(a))).slice(0, MAX_ROWS);
}

export async function decide(actor: DecisionActor, kind: DeskPayment["kind"], id: string, action: "confirm" | "reject" | "cancel", reason: string): Promise<void> {
  if (kind === "stage") {
    if (action === "cancel") throw new AccessError("invalid_input", "Un paiement de stage se corrige depuis le dossier de stage.");
    const own = await prisma.stageApplication.findUnique({ where: { id }, select: { userId: true } });
    if (own?.userId === actor.id && !actor.owner) throw new AccessError("forbidden", "Vous ne pouvez pas confirmer votre propre paiement : un autre administrateur doit le faire.");
    await adminUpdate(actor.id, id, { paymentDecision: action });
    return;
  }
  if (action === "confirm") await confirmPayment(actor, id);
  else if (action === "reject") await rejectPayment(actor, id, reason);
  else await cancelPayment(actor, id, reason);
}

export interface ConsoleSummary {
  toVerify: number;
  openRequests: number;
  /** Réservé au propriétaire. */
  revenue: null | {
    todayUsd: number;
    monthUsd: number;
    totalUsd: number;
    byService: Array<{ service: string; count: number; usd: number }>;
    /** Encaissements confirmés aujourd'hui, par administrateur : à comparer aux relevés Mobile Money. */
    todayByAdmin: Array<{ name: string; count: number; usd: number }>;
    users: number;
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

export interface Receipt {
  userId: string;
  usd: number;
  service: string;
  at: Date | null;
  /** Administrateur qui a confirmé ; inconnu pour un stage. */
  by: string | null;
}

/** Tous les encaissements confirmés (questionnaire, interprétation, stage) : source unique de la console et du Team OS. */
export async function listReceipts(): Promise<Receipt[]> {
  const [payments, stages] = await Promise.all([
    prisma.payment.findMany({ where: { provider: MANUAL_PROVIDER, status: "succeeded" }, select: { userId: true, amountUsd: true, entitlementKey: true, decidedAt: true, decidedById: true } }),
    prisma.stageApplication.findMany({ where: { paidAt: { not: null } }, select: { userId: true, packOptions: true, paidAt: true, paymentStatus: true } }),
  ]);
  return [
    ...payments.map((p) => ({ userId: p.userId, usd: Number(p.amountUsd.toString()), service: SERVICE[p.entitlementKey] ?? p.entitlementKey, at: p.decidedAt, by: p.decidedById })),
    // Un dossier réglé sans option enregistrée couvre tout l'accompagnement (règle de paidOptions).
    ...stages
      .filter((s) => isPaid(s.paymentStatus))
      .map((s) => ({ userId: s.userId, usd: optionsTotal(paidOptions({ paymentStatus: s.paymentStatus, packOptions: options(s.packOptions) })), service: "Stage", at: s.paidAt, by: null })),
  ];
}

export async function consoleSummary(owner: boolean, now = new Date()): Promise<ConsoleSummary> {
  const [acadia, stages, openRequests] = await Promise.all([
    prisma.payment.count({ where: { provider: MANUAL_PROVIDER, status: "processing" } }),
    prisma.stageApplication.count({ where: { paymentStatus: "a_verifier" } }),
    prisma.supportRequest.count({ where: { status: "open" } }),
  ]);
  const base = { toVerify: acadia + stages, openRequests };
  if (!owner) return { ...base, revenue: null };

  const [entries, users] = await Promise.all([listReceipts(), prisma.user.count()]);
  // « Aujourd'hui » et « ce mois » à l'heure de la RDC, pas à celle du serveur.
  const today = dayKey(now);
  const sum = (list: typeof entries) => round(list.reduce((t, e) => t + e.usd, 0));
  const todays = entries.filter((e) => e.at && dayKey(e.at) === today);
  const group = (list: typeof entries, key: (e: (typeof entries)[number]) => string) => {
    const map = new Map<string, { count: number; usd: number }>();
    for (const e of list) {
      const g = map.get(key(e)) ?? { count: 0, usd: 0 };
      map.set(key(e), { count: g.count + 1, usd: round(g.usd + e.usd) });
    }
    return [...map.entries()].sort((a, b) => b[1].usd - a[1].usd);
  };
  const admins = await prisma.user.findMany({ where: { id: { in: [...new Set(todays.flatMap((e) => (e.by ? [e.by] : [])))] } }, select: { id: true, firstName: true, lastName: true } });
  const nameOf = new Map(admins.map((a) => [a.id, fullName(a)]));
  return {
    ...base,
    revenue: {
      todayUsd: sum(todays),
      monthUsd: sum(entries.filter((e) => e.at && dayKey(e.at).slice(0, 7) === today.slice(0, 7))),
      totalUsd: sum(entries),
      byService: group(entries, (e) => e.service).map(([service, g]) => ({ service, ...g })),
      todayByAdmin: group(todays, (e) => (e.by ? (nameOf.get(e.by) ?? "Compte supprimé") : "Stages")).map(([name, g]) => ({ name, ...g })),
      users,
    },
  };
}
