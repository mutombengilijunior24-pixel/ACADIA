import { describe, expect, it } from "vitest";

import {
  accessDeclarationSchema,
  billingSettingsSchema,
  contactPhoneSchema,
  DEFAULT_BILLING_SETTINGS,
  formatDue,
  isValidPair,
  parseScope,
  priceOf,
  sameSubject,
  subjectChangeAllowed,
  subjectsRelated,
  supportRequestSchema,
  toCdf,
} from "@/lib/core/billing/access";

const spaces = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");

describe("règles de paiement d'ACADIA", () => {
  it("prix décidés : 3,79 $ et 14,99 $, paiement éteint au départ", () => {
    expect(DEFAULT_BILLING_SETTINGS.active).toBe(false);
    expect(priceOf(DEFAULT_BILLING_SETTINGS, "QUESTIONNAIRE")).toBe(3.79);
    expect(priceOf(DEFAULT_BILLING_SETTINGS, "INTERPRETATION")).toBe(14.99);
  });

  it("montant demandé : dollars, francs, ou les deux ; jamais de francs sans taux", () => {
    expect(spaces(formatDue(3.79, { currency: "usd", cdfPerUsd: 2850 }))).toBe("3,79 $");
    expect(toCdf(3.79, 2850)).toBe(10850); // 10 801,5 arrondi au billet de 50 FC supérieur
    expect(spaces(formatDue(3.79, { currency: "both", cdfPerUsd: 2850 }))).toBe("3,79 $ (ou 10 850 FC)");
    expect(spaces(formatDue(3.79, { currency: "cdf", cdfPerUsd: 2850 }))).toBe("10 850 FC");
    expect(spaces(formatDue(3.79, { currency: "cdf", cdfPerUsd: null }))).toBe("3,79 $");
  });

  it("réglages : prix négatif, taux absurde ou délai vide refusés", () => {
    const ok = { ...DEFAULT_BILLING_SETTINGS };
    expect(billingSettingsSchema.safeParse(ok).success).toBe(true);
    expect(billingSettingsSchema.safeParse({ ...ok, questionnaireUsd: -1 }).success).toBe(false);
    expect(billingSettingsSchema.safeParse({ ...ok, cdfPerUsd: 0 }).success).toBe(false);
    expect(billingSettingsSchema.safeParse({ ...ok, delay: "" }).success).toBe(false);
    expect(billingSettingsSchema.safeParse({ ...ok, interpretationUsd: Number.NaN }).success).toBe(false);
  });

  it("portée d'un paiement : seuls les travaux connus, et le questionnaire seulement pour une enquête", () => {
    expect(parseScope("survey:abc-1")).toEqual({ kind: "survey", id: "abc-1" });
    for (const bad of ["", "survey:", "autre:1", "survey:a b", "__account__", null]) expect(parseScope(bad)).toBeNull();
    expect(isValidPair("QUESTIONNAIRE", { kind: "journey", id: "1" })).toBe(false);
    expect(isValidPair("INTERPRETATION", { kind: "survey", id: "1" })).toBe(true);
  });

  it("sujet verrouillé : seules l'écriture et la ponctuation peuvent varier", () => {
    const paid = "Effet de l'inflation sur le pouvoir d'achat à Lubumbashi";
    expect(sameSubject(paid, "EFFET de l’inflation sur le pouvoir d'achat a Lubumbashi.")).toBe(true);
    expect(subjectChangeAllowed("Le crédit bancaire et les PME de Kinshasa", paid, paid)).toBe(false);
    // Titre déjà enregistré avant le paiement : le conserver n'est pas un changement.
    expect(subjectChangeAllowed("Inflation et pouvoir d'achat", paid, "Inflation et pouvoir d'achat")).toBe(true);
  });

  it("un paiement se relie au même travail, pas à un autre sujet", () => {
    const a = "Effet de l'inflation sur le pouvoir d'achat des ménages à Lubumbashi";
    expect(subjectsRelated(a, "Inflation et pouvoir d'achat des ménages de Lubumbashi")).toBe(true);
    expect(subjectsRelated(a, "Analyse de la rentabilité financière de la Gécamines")).toBe(false);
    expect(subjectsRelated("", "")).toBe(true);
    expect(subjectsRelated("", a)).toBe(false);
  });

  it("déclaration : numéro congolais et numéro de transaction normalisés", () => {
    const base = { key: "QUESTIONNAIRE", scope: "survey:s1", account: "+243810000001", senderPhone: "081 234 56 78", transactionId: " pp 2412.1030 .a1 " };
    const ok = accessDeclarationSchema.parse(base);
    expect(ok).toMatchObject({ senderPhone: "+243812345678", transactionId: "PP2412.1030.A1" });
    expect(accessDeclarationSchema.safeParse({ ...base, senderPhone: "12" }).success).toBe(false);
    expect(accessDeclarationSchema.safeParse({ ...base, transactionId: "<script>" }).success).toBe(false);
    expect(accessDeclarationSchema.safeParse({ ...base, scope: "__account__" }).success).toBe(false);
  });

  it("contact d'urgence : numéro congolais ou étranger avec indicatif", () => {
    expect(contactPhoneSchema.parse("085 644 56 12")).toBe("+243856445612");
    expect(contactPhoneSchema.parse("+32 470 12 34 56")).toBe("+32470123456");
    expect(contactPhoneSchema.safeParse("bonjour").success).toBe(false);
  });

  it("demande de correction : le sujet corrigé et le travail concerné sont obligatoires", () => {
    const message = "Il y a une faute dans mon sujet.";
    expect(supportRequestSchema.safeParse({ kind: "subject", message, scope: "survey:s1", proposedSubject: "Le bon sujet corrigé" }).success).toBe(true);
    expect(supportRequestSchema.safeParse({ kind: "subject", message, scope: "survey:s1" }).success).toBe(false);
    expect(supportRequestSchema.safeParse({ kind: "questions", message, scope: "journey:s1" }).success).toBe(false);
  });
});
