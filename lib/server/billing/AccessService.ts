// ============================================================
// ACADIA — ACCÈS PAYANTS (questionnaire publié, interprétation)
//
// Point UNIQUE de décision : « ce compte a-t-il le droit de publier
// cette enquête / de voir cette interprétation ? ». Réutilise les
// modèles Payment et Entitlement ; le droit est toujours rattaché à un
// travail précis (projectId = "survey:<id>" ou "journey:<id>").
//
// Paiement : Mobile Money déclaré par l'étudiant puis confirmé par un
// administrateur, comme pour les Stages. Le prix vient des réglages du
// serveur, jamais du navigateur. Rien n'est ouvert sans confirmation.
//
// L'interrupteur (réglage « active ») éteint : tout reste ouvert.
// ============================================================

import type { Payment, Prisma } from "@prisma/client";

import {
  billingSettingsSchema,
  DEFAULT_BILLING_SETTINGS,
  formatDue,
  formatScope,
  isValidPair,
  parseScope,
  priceOf,
  sameSubject,
  subjectChangeAllowed,
  subjectsRelated,
  toCdf,
  type AccessDeclaration,
  type AccessKey,
  type AccessScope,
  type AccessState,
  type BillingSettings,
  type Contact,
  type DeclarationView,
} from "@/lib/core/billing/access";
import { normalizeMsisdn, paymentReference } from "@/lib/core/stages/momo";
import { logAudit } from "@/lib/server/audit/AuditLog";
import { prisma } from "@/lib/server/db/prisma";
import { getMomoAccounts } from "@/lib/server/stages/StageService";
import { publishSurvey } from "@/lib/server/survey/SurveyStore";
import { createNotification } from "@/lib/supervision/NotificationStore";

export const MANUAL_PROVIDER = "momo_manual";
const SETTINGS_KEY = "acadia_billing";
const ACCOUNT_SCOPE = "__account__";
const FREE_KEY = "FREE_FOR_LIFE";

export interface AccessUser {
  id: string;
  role: string;
}

export class AccessError extends Error {
  constructor(
    readonly code: "not_found" | "forbidden" | "invalid_input" | "invalid_state" | "conflict",
    message: string,
  ) {
    super(message);
  }
}

export function accessErrorResponse(error: unknown): Response {
  if (error instanceof AccessError) {
    const status = { not_found: 404, forbidden: 403, invalid_input: 400, invalid_state: 409, conflict: 409 }[error.code];
    return Response.json({ error: error.message, code: error.code }, { status });
  }
  console.error("[billing-access]", error instanceof Error ? error.message : "erreur inconnue");
  return Response.json({ error: "Erreur du serveur. Réessayez dans un instant.", code: "server_error" }, { status: 500 });
}

/* ------------------------------------ Réglages ------------------------------------ */

export async function getBillingSettings(): Promise<BillingSettings> {
  const row = await prisma.stageSetting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row) return DEFAULT_BILLING_SETTINGS;
  try {
    const parsed = billingSettingsSchema.safeParse({ ...DEFAULT_BILLING_SETTINGS, ...JSON.parse(row.value) });
    if (parsed.success) return parsed.data;
  } catch {
    // Réglage illisible : traité ci-dessous.
  }
  // Un réglage illisible ne doit jamais ouvrir gratuitement ce qui était payant.
  console.error("[billing-access] Réglages de paiement illisibles : prix par défaut appliqués, paiement actif.");
  return { ...DEFAULT_BILLING_SETTINGS, active: true };
}

export async function setBillingSettings(ownerId: string, next: BillingSettings): Promise<{ settings: BillingSettings; keptOpen: number }> {
  const before = await getBillingSettings();
  // À l'allumage : les travaux déjà aboutis restent ouverts (avant d'activer les verrous).
  const keptOpen = next.active && !before.active ? await keepExistingWorksOpen() : 0;
  const value = JSON.stringify(next);
  await prisma.stageSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value, updatedById: ownerId }, update: { value, updatedById: ownerId } });
  await logAudit({ actorId: ownerId, action: "BILLING_SETTINGS_UPDATED", entityType: "BillingSettings", entityId: SETTINGS_KEY, metadata: { active: next.active, questionnaireUsd: next.questionnaireUsd, interpretationUsd: next.interpretationUsd, keptOpen } });
  return { settings: next, keptOpen };
}

const researchTitle = (payload: string): string | null => {
  try {
    const title = (JSON.parse(payload) as { research?: { title?: unknown } | null }).research?.title;
    return typeof title === "string" && title.trim() ? title.trim() : null;
  } catch {
    return null;
  }
};

/** Enquêtes déjà publiées et interprétations dont les résultats ont déjà été obtenus : accès conservé. */
async function keepExistingWorksOpen(): Promise<number> {
  const surveys = await prisma.survey.findMany({ where: { publicId: { not: null } }, select: { id: true, ownerId: true, title: true } });
  // L'instantané est enregistré par JSON.stringify : ces fragments indiquent que l'étape des résultats a été atteinte.
  const sessions = await prisma.journeySession.findMany({
    where: {
      OR: [
        { kind: "survey", payload: { contains: '"hadResults":true' } },
        { kind: "finance", payload: { contains: '"criteriaConfirmedKey":"' } },
        { kind: "econometrie", payload: { contains: '"modelConfirmedKey":"' } },
      ],
    },
    select: { id: true, ownerId: true, title: true, payload: true },
  });
  const data: Prisma.EntitlementCreateManyInput[] = [
    ...surveys.map((s) => ({ userId: s.ownerId, projectId: `survey:${s.id}`, key: "QUESTIONNAIRE", source: "existing", subject: s.title })),
    ...sessions.map((s) => ({ userId: s.ownerId, projectId: `journey:${s.id}`, key: "INTERPRETATION", source: "existing", subject: researchTitle(s.payload) ?? s.title })),
  ];
  if (!data.length) return 0;
  return (await prisma.entitlement.createMany({ data, skipDuplicates: true })).count;
}

/* ------------------------------------ Comptes gratuits à vie ------------------------------------ */

export interface FreeAccountRow {
  userId: string;
  email: string;
  name: string;
  grantedAt: string;
}

const personName = (u: { firstName: string; lastName: string | null }) => `${u.firstName} ${u.lastName ?? ""}`.trim();

export async function isFreeAccount(userId: string): Promise<boolean> {
  const row = await prisma.entitlement.findUnique({ where: { userId_projectId_key: { userId, projectId: ACCOUNT_SCOPE, key: FREE_KEY } }, select: { status: true } });
  return row?.status === "active";
}

export async function listFreeAccounts(): Promise<FreeAccountRow[]> {
  const rows = await prisma.entitlement.findMany({ where: { projectId: ACCOUNT_SCOPE, key: FREE_KEY, status: "active" }, orderBy: { grantedAt: "desc" } });
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, email: true, firstName: true, lastName: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows.flatMap((r) => {
    const u = byId.get(r.userId);
    return u ? [{ userId: u.id, email: u.email, name: personName(u), grantedAt: r.grantedAt.toISOString() }] : [];
  });
}

export async function grantFreeAccount(ownerId: string, userId: string): Promise<void> {
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new AccessError("not_found", "Compte introuvable.");
  await prisma.entitlement.upsert({
    where: { userId_projectId_key: { userId, projectId: ACCOUNT_SCOPE, key: FREE_KEY } },
    create: { userId, projectId: ACCOUNT_SCOPE, key: FREE_KEY, source: "admin_grant" },
    update: { status: "active", source: "admin_grant", grantedAt: new Date() },
  });
  await logAudit({ actorId: ownerId, action: "FREE_ACCOUNT_GRANTED", entityType: "User", entityId: userId });
}

export async function revokeFreeAccount(ownerId: string, userId: string): Promise<void> {
  const { count } = await prisma.entitlement.updateMany({ where: { userId, projectId: ACCOUNT_SCOPE, key: FREE_KEY, status: "active" }, data: { status: "revoked" } });
  if (!count) throw new AccessError("not_found", "Ce compte n'est pas gratuit à vie.");
  await logAudit({ actorId: ownerId, action: "FREE_ACCOUNT_REVOKED", entityType: "User", entityId: userId });
}

/* ------------------------------------ Décision d'accès ------------------------------------ */

/** Vérifie que le travail appartient au compte ; renvoie son sujet (null s'il n'est pas encore écrit). */
async function ownedSubject(userId: string, scope: AccessScope): Promise<string | null> {
  if (scope.kind === "survey") {
    const row = await prisma.survey.findUnique({ where: { id: scope.id }, select: { ownerId: true, title: true } });
    if (!row) throw new AccessError("not_found", "Enquête introuvable.");
    if (row.ownerId !== userId) throw new AccessError("forbidden", "Cette enquête ne vous appartient pas.");
    return row.title.trim() || null;
  }
  if (scope.kind === "journey") {
    const row = await prisma.journeySession.findUnique({ where: { id: scope.id }, select: { ownerId: true, payload: true } });
    if (!row) throw new AccessError("not_found", "Interprétation introuvable.");
    if (row.ownerId !== userId) throw new AccessError("forbidden", "Cette interprétation ne vous appartient pas.");
    return researchTitle(row.payload);
  }
  const row = await prisma.researchProject.findUnique({ where: { id: scope.id }, select: { ownerId: true, title: true } });
  if (!row) throw new AccessError("not_found", "Projet introuvable.");
  if (row.ownerId !== userId) throw new AccessError("forbidden", "Ce projet ne vous appartient pas.");
  return row.title?.trim() || null;
}

/** Les anciens projets de recherche utilisent leur identifiant seul (EntitlementService). */
const projectIdOf = (scope: AccessScope) => (scope.kind === "research" ? scope.id : formatScope(scope));
const ACCEPTED_SOURCES = new Set(["payment", "existing", "admin_grant", "promo"]);

async function entitlementFor(userId: string, key: AccessKey, scope: AccessScope) {
  const row = await prisma.entitlement.findUnique({ where: { userId_projectId_key: { userId, projectId: projectIdOf(scope), key } } });
  if (!row || row.status !== "active") return null;
  // Un droit obtenu pendant la bêta ne vaut que pour l'ancien parcours de recherche où il a été accordé.
  return ACCEPTED_SOURCES.has(row.source) || (scope.kind === "research" && row.source === "beta_free") ? row : null;
}

const unlocked = (row: { unlockedUntil: Date | null }) => !!row.unlockedUntil && row.unlockedUntil > new Date();

function declarationView(p: Payment): DeclarationView {
  const status = p.status === "succeeded" ? "confirme" : p.status === "processing" ? "a_verifier" : p.status === "cancelled" ? "annule" : "refuse";
  return {
    id: p.id,
    status,
    amountUsd: Number(p.amountUsd.toString()),
    amountCdf: p.amountCdf,
    operator: p.creditedOperator,
    number: p.creditedNumber,
    senderPhone: p.senderPhone,
    transactionId: p.transactionId,
    reason: p.failureReason,
    declaredAt: p.declaredAt?.toISOString() ?? null,
  };
}

const latestManual = (userId: string, key: AccessKey, scope: AccessScope) => prisma.payment.findFirst({ where: { userId, projectId: projectIdOf(scope), entitlementKey: key, provider: MANUAL_PROVIDER }, orderBy: { createdAt: "desc" } });

export async function listContacts(): Promise<Contact[]> {
  const rows = await prisma.accountAdmin.findMany({ where: { active: true, showAsContact: true }, orderBy: { createdAt: "asc" }, select: { displayName: true, phone: true } });
  return rows.map((r) => ({ name: r.displayName, phone: r.phone }));
}

/** Interprétation déjà payée pour ce même sujet (une enquête et une interprétation au plus par paiement). */
async function findLinkable(userId: string, scope: AccessScope, subject: string | null) {
  if (!subject || scope.kind === "research") return null;
  const rows = await prisma.entitlement.findMany({ where: { userId, key: "INTERPRETATION", status: "active", source: "payment", paymentId: { not: null } } });
  const prefix = `${scope.kind}:`;
  for (const row of rows) {
    if (!row.projectId || !row.subject || row.projectId.startsWith(prefix)) continue;
    if (rows.some((other) => other.paymentId === row.paymentId && other.projectId?.startsWith(prefix))) continue;
    if (subjectsRelated(row.subject, subject)) return row;
  }
  return null;
}

/** État complet pour l'écran : ouvert, ou fermé avec le prix, les numéros et la dernière déclaration. */
export async function getAccess(user: AccessUser, key: AccessKey, scope: AccessScope | null): Promise<AccessState> {
  if (scope && !isValidPair(key, scope)) throw new AccessError("invalid_input", "Service inconnu pour ce travail.");
  const base = { key, scope: scope ? formatScope(scope) : null, granted: true, lockedSubject: null, offer: null };
  const settings = await getBillingSettings();
  const subject = scope ? await ownedSubject(user.id, scope) : null;
  // Prix mis à zéro par le propriétaire : le service est offert à tous.
  if (!settings.active || priceOf(settings, key) === 0) return { ...base, reason: "disabled" };
  if (user.role === "admin") return { ...base, reason: "owner" };
  if (await isFreeAccount(user.id)) return { ...base, reason: "free_account" };
  const right = scope ? await entitlementFor(user.id, key, scope) : null;
  if (right) return { ...base, reason: right.source === "payment" ? "payment" : "existing", lockedSubject: right.subject && !unlocked(right) ? right.subject : null };

  const priceUsd = priceOf(settings, key);
  const [momo, contacts, last, linkable] = await Promise.all([
    getMomoAccounts(),
    listContacts(),
    scope ? latestManual(user.id, key, scope) : null,
    scope && key === "INTERPRETATION" ? findLinkable(user.id, scope, subject) : null,
  ]);
  return {
    ...base,
    granted: false,
    reason: null,
    offer: {
      subject,
      priceUsd,
      priceCdf: toCdf(priceUsd, settings.cdfPerUsd),
      due: formatDue(priceUsd, settings),
      delay: settings.delay,
      reference: scope ? paymentReference(formatScope(scope)).replace(/^MNJ-/, "ACA-") : null,
      momo: momo.filter((m) => m.active).map(({ operator, number, name }) => ({ operator, number, name })),
      contacts,
      declaration: last ? declarationView(last) : null,
      linkable: linkable ? { scope: linkable.projectId!, subject: linkable.subject! } : null,
    },
  };
}

/** Décision seule (routes protégées) : pas de prix ni de coordonnées. */
export async function hasAccess(user: AccessUser, key: AccessKey, scope: AccessScope): Promise<boolean> {
  const settings = await getBillingSettings();
  if (!settings.active || priceOf(settings, key) === 0 || user.role === "admin") return true;
  return (await isFreeAccount(user.id)) || !!(await entitlementFor(user.id, key, scope));
}

/** Garde de route : null si l'accès est ouvert, sinon la réponse 402 à renvoyer telle quelle. */
export async function paymentRequired(user: AccessUser, key: AccessKey, scope: AccessScope, message: string): Promise<Response | null> {
  if (await hasAccess(user, key, scope)) return null;
  return Response.json({ error: message, code: "payment_required", key, scope: formatScope(scope) }, { status: 402 });
}

/* ------------------------------------ Verrou du sujet ------------------------------------ */

/** Refuse qu'un travail payé change de sujet (le renommer exige l'accord d'un administrateur). */
export async function assertSubjectUnchanged(user: AccessUser, key: AccessKey, scope: AccessScope, next: string, stored: () => Promise<string | null>): Promise<void> {
  if (!(await getBillingSettings()).active || user.role === "admin") return;
  const right = await entitlementFor(user.id, key, scope);
  if (!right?.subject || unlocked(right) || sameSubject(next, right.subject)) return;
  if (await isFreeAccount(user.id)) return;
  if (!subjectChangeAllowed(next, right.subject, await stored())) {
    throw new AccessError("conflict", `Le sujet de ce travail est verrouillé : « ${right.subject} ». Pour corriger une faute, envoyez une demande à l'équipe ; pour un autre sujet, commencez un nouveau travail.`);
  }
}

/** Une enquête payée dont les réponses arrivent ne change plus de questions, sauf ouverture accordée. */
export async function questionsLocked(user: AccessUser, surveyId: string): Promise<boolean> {
  if (!(await getBillingSettings()).active || user.role === "admin" || (await isFreeAccount(user.id))) return false;
  const right = await entitlementFor(user.id, "QUESTIONNAIRE", { kind: "survey", id: surveyId });
  if (!right || unlocked(right)) return false;
  return (await prisma.surveyResponse.count({ where: { surveyId } })) > 0;
}

/* ------------------------------------ Créations avec l'IA offertes ------------------------------------ */

const AI_ACTION = "AI_QUESTIONNAIRE_CREATED" as const;

/** null si une création avec l'IA est possible, sinon la réponse 402 à renvoyer. */
export async function aiQuotaReached(user: AccessUser): Promise<Response | null> {
  const settings = await getBillingSettings();
  if (!settings.active || user.role === "admin" || (await isFreeAccount(user.id))) return null;
  const [used, paid] = await Promise.all([
    prisma.auditLog.count({ where: { actorId: user.id, action: AI_ACTION } }),
    prisma.entitlement.count({ where: { userId: user.id, key: "QUESTIONNAIRE", source: "payment", status: "active" } }),
  ]);
  const allowed = settings.freeAiGenerations * (1 + paid);
  if (used < allowed) return null;
  return Response.json(
    {
      error: `Vous avez utilisé vos ${allowed} créations avec l'IA offertes. Vous pouvez toujours coller ou écrire votre questionnaire ; chaque questionnaire publié vous en redonne ${settings.freeAiGenerations}.`,
      code: "ai_quota",
    },
    { status: 402 },
  );
}

export const recordAiCreation = (userId: string, entityId?: string) => logAudit({ actorId: userId, action: AI_ACTION, entityType: "Questionnaire", entityId });

/* ------------------------------------ Déclaration par l'étudiant ------------------------------------ */

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

export async function declareAccessPayment(user: AccessUser, input: AccessDeclaration): Promise<AccessState> {
  const scope = parseScope(input.scope)!;
  const state = await getAccess(user, input.key, scope);
  if (state.granted) throw new AccessError("invalid_state", "Cet accès est déjà ouvert : rechargez la page.");
  const offer = state.offer!;
  if (!offer.subject) throw new AccessError("invalid_state", "Écrivez d'abord votre sujet : le paiement couvre un sujet précis.");
  const account = offer.momo.find((m) => normalizeMsisdn(m.number) === normalizeMsisdn(input.account));
  if (!account) throw new AccessError("invalid_input", "Ce numéro n'est pas (ou plus) proposé : choisissez un numéro affiché.");
  // Le même SMS ne peut pas payer un stage ET un travail ACADIA.
  if (await prisma.stageApplication.findFirst({ where: { payTransactionId: input.transactionId }, select: { id: true } })) {
    throw new AccessError("conflict", "Ce numéro de transaction a déjà servi pour un autre paiement. Vérifiez-le dans votre SMS.");
  }
  const projectId = projectIdOf(scope);
  const amounts = { amountUsd: offer.priceUsd, amountCdf: offer.priceCdf };
  const data = {
    subject: offer.subject,
    creditedOperator: account.operator,
    creditedNumber: account.number,
    senderPhone: input.senderPhone,
    transactionId: input.transactionId,
    declaredAt: new Date(),
  };
  try {
    // Correction d'une déclaration encore en attente : la même ligne est mise à jour (jamais deux paiements ouverts),
    // au montant demandé le jour où l'étudiant a payé.
    const updated = await prisma.payment.updateMany({ where: { userId: user.id, projectId, entitlementKey: input.key, provider: MANUAL_PROVIDER, status: "processing" }, data });
    if (!updated.count) {
      const previous = await prisma.payment.count({ where: { userId: user.id, projectId, entitlementKey: input.key, provider: MANUAL_PROVIDER } });
      await prisma.payment.create({
        data: { ...data, ...amounts, userId: user.id, projectId, entitlementKey: input.key, currency: "USD", status: "processing", provider: MANUAL_PROVIDER, idempotencyKey: `manual:${user.id}:${projectId}:${input.key}:${previous}` },
      });
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new AccessError("conflict", "Ce numéro de transaction a déjà été déclaré. Vérifiez-le dans votre SMS ou contactez l'équipe.");
    throw e;
  }
  await logAudit({ actorId: user.id, action: "ACCESS_PAYMENT_DECLARED", entityType: "Payment", entityId: projectId, metadata: { key: input.key, amountUsd: offer.priceUsd, operator: account.operator } });
  return getAccess(user, input.key, scope);
}

/** Utiliser une interprétation déjà payée pour ce même sujet (enquête ↔ interprétation). */
export async function linkAccess(user: AccessUser, scope: AccessScope): Promise<AccessState> {
  const subject = await ownedSubject(user.id, scope);
  const source = await findLinkable(user.id, scope, subject);
  if (!source) throw new AccessError("not_found", "Aucune interprétation payée ne correspond à ce sujet.");
  const projectId = projectIdOf(scope);
  await prisma.entitlement.upsert({
    where: { userId_projectId_key: { userId: user.id, projectId, key: "INTERPRETATION" } },
    create: { userId: user.id, projectId, key: "INTERPRETATION", source: "payment", paymentId: source.paymentId, subject },
    update: { status: "active", source: "payment", paymentId: source.paymentId, subject },
  });
  await logAudit({ actorId: user.id, action: "ENTITLEMENT_GRANTED", entityType: "Entitlement", entityId: projectId, metadata: { linkedFrom: source.projectId ?? undefined } });
  return getAccess(user, "INTERPRETATION", scope);
}

export interface MyPayment extends DeclarationView {
  key: AccessKey;
  subject: string | null;
  href: string | null;
}

const hrefOf = (projectId: string | null, key: string): string | null => {
  const scope = parseScope(projectId);
  if (!scope) return projectId ? `/dashboard/research/${projectId}` : null;
  if (scope.kind === "journey") return `/dashboard/journey?s=${scope.id}`;
  return key === "INTERPRETATION" ? `/dashboard/survey/${scope.id}/analytics` : `/dashboard/survey/${scope.id}`;
};

export async function listMyPayments(userId: string): Promise<MyPayment[]> {
  const rows = await prisma.payment.findMany({ where: { userId, provider: MANUAL_PROVIDER }, orderBy: { createdAt: "desc" }, take: 30 });
  return rows.map((p) => ({ ...declarationView(p), key: p.entitlementKey as AccessKey, subject: p.subject, href: hrefOf(p.projectId, p.entitlementKey) }));
}

/* ------------------------------------ Décision d'un administrateur ------------------------------------ */

export interface DecisionActor {
  id: string;
  /** Propriétaire : peut aussi annuler un accès déjà ouvert. */
  owner: boolean;
}

export async function confirmPayment(actor: DecisionActor, paymentId: string): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.provider !== MANUAL_PROVIDER) throw new AccessError("not_found", "Paiement introuvable.");
  if (payment.userId === actor.id && !actor.owner) throw new AccessError("forbidden", "Vous ne pouvez pas confirmer votre propre paiement : un autre administrateur doit le faire.");
  await prisma.$transaction(async (tx) => {
    // Mise à jour conditionnelle : deux administrateurs qui cliquent en même temps ne confirment qu'une fois.
    const { count } = await tx.payment.updateMany({ where: { id: paymentId, status: "processing" }, data: { status: "succeeded", decidedAt: new Date(), decidedById: actor.id, failureReason: null } });
    if (!count) throw new AccessError("invalid_state", "Ce paiement a déjà été traité.");
    const right = { status: "active", source: "payment", paymentId, subject: payment.subject, unlockedUntil: null };
    await tx.entitlement.upsert({
      where: { userId_projectId_key: { userId: payment.userId, projectId: payment.projectId!, key: payment.entitlementKey } },
      create: { userId: payment.userId, projectId: payment.projectId!, key: payment.entitlementKey, ...right },
      update: { ...right, grantedAt: new Date() },
    });
  });
  await logAudit({ actorId: actor.id, action: "ACCESS_PAYMENT_CONFIRMED", entityType: "Payment", entityId: paymentId, metadata: { key: payment.entitlementKey, amountUsd: Number(payment.amountUsd.toString()), studentId: payment.userId } });

  // L'étudiant avait demandé à publier : l'enquête est mise en ligne sans qu'il ait à revenir cliquer.
  let published = false;
  const scope = parseScope(payment.projectId);
  if (payment.entitlementKey === "QUESTIONNAIRE" && scope?.kind === "survey") {
    const survey = await prisma.survey.findUnique({ where: { id: scope.id }, select: { status: true, publicId: true, _count: { select: { questions: true } } } });
    if (survey && !survey.publicId && survey._count.questions > 0) {
      published = !!(await publishSurvey(scope.id).catch(() => null));
      if (published) await logAudit({ actorId: actor.id, action: "SURVEY_PUBLISHED", entityType: "Survey", entityId: scope.id, metadata: { afterPayment: true } });
    }
  }
  await notify(payment.userId, "payment_confirmed", "Paiement confirmé", payment.entitlementKey === "QUESTIONNAIRE" ? `« ${payment.subject ?? "Votre enquête"} » ${published ? "est en ligne : partagez votre lien." : "peut être publiée."}` : `Les résultats de « ${payment.subject ?? "votre travail"} » sont ouverts.`);
}

export async function rejectPayment(actor: DecisionActor, paymentId: string, reason: string): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.provider !== MANUAL_PROVIDER) throw new AccessError("not_found", "Paiement introuvable.");
  // Le numéro de transaction est libéré : il pourra être déclaré à nouveau, correctement.
  const { count } = await prisma.payment.updateMany({ where: { id: paymentId, status: "processing" }, data: { status: "failed", failureReason: reason, transactionId: null, decidedAt: new Date(), decidedById: actor.id } });
  if (!count) throw new AccessError("invalid_state", "Ce paiement a déjà été traité.");
  await logAudit({ actorId: actor.id, action: "ACCESS_PAYMENT_REJECTED", entityType: "Payment", entityId: paymentId, metadata: { key: payment.entitlementKey, transactionId: payment.transactionId ?? undefined, studentId: payment.userId } });
  await notify(payment.userId, "payment_rejected", "Paiement à corriger", `${reason} Ouvrez votre travail pour corriger votre déclaration.`);
}

/** Confirmation faite par erreur : le propriétaire referme l'accès (une enquête en ligne est suspendue). */
export async function cancelPayment(actor: DecisionActor, paymentId: string, reason: string): Promise<void> {
  if (!actor.owner) throw new AccessError("forbidden", "Seul le propriétaire peut annuler un accès déjà ouvert.");
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.provider !== MANUAL_PROVIDER) throw new AccessError("not_found", "Paiement introuvable.");
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({ where: { id: paymentId, status: "succeeded" }, data: { status: "cancelled", failureReason: reason, decidedAt: new Date(), decidedById: actor.id } });
    if (!count) throw new AccessError("invalid_state", "Ce paiement n'est pas confirmé.");
    await tx.entitlement.updateMany({ where: { paymentId }, data: { status: "revoked" } });
    const scope = parseScope(payment.projectId);
    if (payment.entitlementKey === "QUESTIONNAIRE" && scope?.kind === "survey") await tx.survey.updateMany({ where: { id: scope.id, status: "active" }, data: { status: "suspended" } });
  });
  await logAudit({ actorId: actor.id, action: "ENTITLEMENT_REVOKED", entityType: "Payment", entityId: paymentId, metadata: { key: payment.entitlementKey, studentId: payment.userId } });
  await notify(payment.userId, "payment_rejected", "Accès refermé", reason);
}

export async function notify(userId: string, type: "payment_confirmed" | "payment_rejected" | "request_answered", title: string, body: string): Promise<void> {
  // Une notification manquée ne doit jamais annuler une décision déjà enregistrée.
  await createNotification({ userId, type, title, body }).catch(() => undefined);
}

