// ACADIA — accès payants : règles partagées par le serveur et le navigateur (aucun accès à la base ici).
//
// Deux services sont vendus : publier un questionnaire (QUESTIONNAIRE) et obtenir l'interprétation
// de ses données (INTERPRETATION). Un paiement couvre UN sujet : un droit est toujours rattaché à un
// travail précis (une enquête ou une interprétation), jamais au compte entier.

import { z } from "zod";

import { normalizeMsisdn, normalizeTransactionId } from "@/lib/core/stages/momo";

export const ACCESS_KEYS = ["QUESTIONNAIRE", "INTERPRETATION"] as const;
export type AccessKey = (typeof ACCESS_KEYS)[number];

export const ACCESS_LABELS: Record<AccessKey, { title: string; covers: string[] }> = {
  QUESTIONNAIRE: {
    title: "Publier mon questionnaire",
    covers: ["Votre lien public à partager (WhatsApp, QR code)", "Réponses illimitées pour cette enquête", "Statistiques et export Excel des réponses"],
  },
  INTERPRETATION: {
    title: "Interpréter mes données",
    covers: ["Tous les résultats et tests de votre sujet", "Le raisonnement et la réponse à chaque hypothèse", "Votre chapitre de résultats, à télécharger en Word et Excel", "Recalculs illimités sur ce même sujet"],
  },
};

/* ------------------------------------ Portée d'un droit ------------------------------------ */

export const SCOPE_KINDS = ["survey", "journey", "research"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];
export interface AccessScope {
  kind: ScopeKind;
  id: string;
}

export function parseScope(value: string | null | undefined): AccessScope | null {
  const m = /^(survey|journey|research):([A-Za-z0-9_-]{1,64})$/.exec(value ?? "");
  return m ? { kind: m[1] as ScopeKind, id: m[2] } : null;
}

export const formatScope = (scope: AccessScope) => `${scope.kind}:${scope.id}`;

/** Un questionnaire ne se publie que depuis une enquête ; une interprétation peut partir des trois. */
export const isValidPair = (key: AccessKey, scope: AccessScope) => key === "INTERPRETATION" || scope.kind === "survey";

/* ------------------------------------ Réglages ------------------------------------ */

const price = z.number().min(0).max(1000).transform((v) => Math.round(v * 100) / 100);

export const billingSettingsSchema = z.object({
  /** Interrupteur général : éteint, tout reste ouvert. */
  active: z.boolean(),
  questionnaireUsd: price,
  interpretationUsd: price,
  /** Francs congolais pour 1 dollar ; null = montant en dollars seulement. */
  cdfPerUsd: z.number().min(100).max(1_000_000).nullable(),
  /** Monnaie demandée à l'étudiant. */
  currency: z.enum(["usd", "cdf", "both"]),
  /** Délai annoncé, ex. « sous 24 heures ». */
  delay: z.string().trim().min(2).max(80),
  /** Créations de questionnaire avec l'IA offertes par compte (puis autant par questionnaire payé). */
  freeAiGenerations: z.number().int().min(0).max(50),
});
export type BillingSettings = z.infer<typeof billingSettingsSchema>;

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  active: false,
  questionnaireUsd: 3.79,
  interpretationUsd: 14.99,
  cdfPerUsd: null,
  currency: "usd",
  delay: "sous 24 heures",
  freeAiGenerations: 3,
};

export const priceOf = (settings: Pick<BillingSettings, "questionnaireUsd" | "interpretationUsd">, key: AccessKey) => (key === "QUESTIONNAIRE" ? settings.questionnaireUsd : settings.interpretationUsd);

/** « 3,79 $ » */
export const formatUsd = (amount: number) => `${amount.toLocaleString("fr-FR", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })} $`;

/** Équivalent en francs, arrondi aux 50 FC supérieurs (les petites coupures n'existent pas en Mobile Money). */
export function toCdf(amountUsd: number, cdfPerUsd: number | null): number | null {
  if (!cdfPerUsd) return null;
  // Arrondi préalable au centime de franc : évite qu'une erreur de virgule flottante ajoute 50 FC.
  return Math.ceil(Math.round(amountUsd * cdfPerUsd * 100) / 100 / 50) * 50;
}

export const formatCdf = (amount: number) => `${amount.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} FC`;

/** Montant demandé, dans la monnaie choisie par le propriétaire (dollars si aucun taux n'est réglé). */
export function formatDue(amountUsd: number, settings: Pick<BillingSettings, "cdfPerUsd" | "currency">): string {
  const cdf = toCdf(amountUsd, settings.cdfPerUsd);
  if (cdf === null || settings.currency === "usd") return formatUsd(amountUsd);
  return settings.currency === "cdf" ? formatCdf(cdf) : `${formatUsd(amountUsd)} (ou ${formatCdf(cdf)})`;
}

/* ------------------------------------ Sujet ------------------------------------ */

/** Deux écritures du même sujet (majuscules, accents, ponctuation, espaces) sont considérées identiques. */
export const normalizeSubject = (subject: string) =>
  subject
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const sameSubject = (a: string, b: string) => normalizeSubject(a) === normalizeSubject(b);

/** Un sujet payé ne change pas : seul l'ancien titre (déjà enregistré) ou le sujet payé est accepté. */
export function subjectChangeAllowed(next: string, locked: string, stored: string | null): boolean {
  return sameSubject(next, locked) || (stored !== null && sameSubject(next, stored));
}

/* ------------------------------------ Déclaration d'un paiement ------------------------------------ */

const scopeString = z.string().refine((v) => parseScope(v) !== null, "Travail inconnu.");

export const accessDeclarationSchema = z.object({
  key: z.enum(ACCESS_KEYS),
  scope: scopeString,
  account: z.string().min(8).max(20),
  transactionId: z
    .string()
    .transform(normalizeTransactionId)
    .pipe(z.string().regex(/^[A-Z0-9.\-_/]{4,40}$/, "Numéro de transaction invalide : recopiez-le tel qu'il figure dans le SMS.")),
  senderPhone: z.string().transform((v, ctx) => {
    const n = normalizeMsisdn(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Indiquez le numéro depuis lequel vous avez payé." });
    return n ?? v;
  }),
});
export type AccessDeclaration = z.infer<typeof accessDeclarationSchema>;

/* ------------------------------------ Demandes à l'équipe ------------------------------------ */

export const REQUEST_KINDS = ["subject", "questions", "payment", "other"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_LABELS: Record<RequestKind, string> = {
  subject: "Corriger mon sujet",
  questions: "Modifier mes questions déjà publiées",
  payment: "Problème de paiement",
  other: "Autre demande",
};

export const supportRequestSchema = z
  .object({
    kind: z.enum(REQUEST_KINDS),
    scope: scopeString.optional(),
    key: z.enum(ACCESS_KEYS).optional(),
    message: z.string().trim().min(5, "Expliquez votre demande en quelques mots.").max(1000),
    proposedSubject: z.string().trim().min(5, "Écrivez le sujet corrigé.").max(200).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "subject" && (!v.proposedSubject || !v.scope)) ctx.addIssue({ code: "custom", message: "Écrivez le sujet corrigé." });
    if (v.kind === "questions" && !v.scope?.startsWith("survey:")) ctx.addIssue({ code: "custom", message: "Choisissez l'enquête à modifier." });
  });
export type SupportRequestInput = z.infer<typeof supportRequestSchema>;

/** Durée d'ouverture des questions accordée par un administrateur. */
export const UNLOCK_HOURS = 48;

/* ------------------------------------ État renvoyé au navigateur ------------------------------------ */

export type GrantReason = "disabled" | "owner" | "free_account" | "payment" | "existing";

export interface Contact {
  name: string;
  phone: string;
}

export interface DeclarationView {
  id: string;
  status: "a_verifier" | "confirme" | "refuse" | "annule";
  amountUsd: number;
  amountCdf: number | null;
  operator: string | null;
  number: string | null;
  senderPhone: string | null;
  transactionId: string | null;
  reason: string | null;
  declaredAt: string | null;
}

export interface AccessState {
  key: AccessKey;
  scope: string | null;
  granted: boolean;
  reason: GrantReason | null;
  /** Sujet verrouillé par le paiement (null si rien n'est verrouillé). */
  lockedSubject: string | null;
  /** Rempli seulement quand l'accès est fermé. */
  offer: {
    subject: string | null;
    priceUsd: number;
    priceCdf: number | null;
    due: string;
    delay: string;
    reference: string | null;
    momo: Array<{ operator: string; number: string; name: string }>;
    contacts: Contact[];
    /** Dernière déclaration pour ce travail, si elle existe. */
    declaration: DeclarationView | null;
    /** Interprétation déjà payée, utilisable pour ce même sujet. */
    linkable: { scope: string; subject: string } | null;
  } | null;
}

/** Deux intitulés parlent-ils du même travail ? (au moins la moitié des mots importants du plus court). */
export function subjectsRelated(a: string, b: string): boolean {
  const words = (s: string) => new Set(normalizeSubject(s).split(" ").filter((w) => w.length >= 4));
  const [x, y] = [words(a), words(b)];
  const smallest = Math.min(x.size, y.size);
  if (!smallest) return sameSubject(a, b);
  return [...x].filter((w) => y.has(w)).length / smallest >= 0.5;
}

/** Numéro d'un contact d'urgence : congolais, ou étranger écrit avec son indicatif (« +32… »). */
export function normalizeContactPhone(input: string): string | null {
  const compact = input.replace(/[^\d+]/g, "");
  if (/^\+(?!243)\d{8,15}$/.test(compact)) return compact;
  return normalizeMsisdn(input);
}

export const contactPhoneSchema = z.string().transform((v, ctx) => {
  const n = normalizeContactPhone(v);
  if (!n) ctx.addIssue({ code: "custom", message: "Numéro de téléphone invalide (ex. +243 85 644 5612)." });
  return n ?? v;
});
