/**
 * Reconnaissance d'une ligne d'état financier : quel poste SYSCOHADA correspond à ce code ou à ce libellé ?
 * Le code (REF) est utilisé seulement s'il est cohérent avec le libellé : l'ancien SYSCOHADA employait
 * d'autres codes. Un libellé qui ressemble à plusieurs postes n'est jamais attribué d'office.
 */
import { contentStems, fold } from "@/lib/core/understanding/text";

import { POSTE_BY_CODE, POSTES, type SectionId } from "./syscohada/chart";

/** Autres écritures courantes des postes (états internes, anciens modèles, abréviations). */
const ALIASES: Record<string, string[]> = {
  AD: ["Total immobilisations incorporelles"],
  AE: ["Frais de développement", "Frais de recherche et de développement"],
  AF: ["Brevets, licences, logiciels", "Logiciels"],
  AG: ["Fonds commercial"],
  AI: ["Total immobilisations corporelles"],
  AK: ["Bâtiments et constructions", "Constructions"],
  AL: ["Aménagements et agencements", "Installations et agencements"],
  AM: ["Matériel et mobilier", "Matériel, mobilier"],
  AN: ["Véhicules"],
  AP: ["Avances et acomptes sur immobilisations"],
  AQ: ["Total immobilisations financières"],
  AZ: ["Actif immobilisé", "Total immobilisations", "Valeurs immobilisées"],
  BB: ["Stocks", "Total stocks", "Stocks et en-cours", "Stocks de marchandises"],
  BG: ["Créances", "Total créances"],
  BH: ["Avances versées aux fournisseurs", "Avances fournisseurs"],
  BI: ["Créances clients", "Clients et comptes rattachés"],
  BJ: ["Autres débiteurs"],
  BK: ["Actif circulant"],
  BS: ["Banques, caisse", "Banque et caisse", "Disponibilités", "Banques, chèques postaux, caisse"],
  BT: ["Trésorerie actif"],
  BZ: ["Total général", "Total actif", "Total de l'actif", "Total bilan", "Total bilan actif"],
  CA: ["Capital social"],
  CB: ["Actionnaires, capital non appelé", "Apporteurs, capital non appelé"],
  CD: ["Primes d'apport, d'émission, de fusion"],
  CF: ["Réserve légale"],
  CG: ["Réserves"],
  CJ: ["Résultat net de l'exercice", "Résultat de l'exercice", "Résultat net"],
  CP: ["Capitaux propres", "Total capitaux propres", "Fonds propres"],
  DA: ["Emprunts et dettes financières", "Emprunts", "Dettes financières"],
  DB: ["Dettes de crédit-bail"],
  DC: ["Provisions financières pour risques et charges"],
  DD: ["Total dettes financières"],
  DF: ["Ressources stables", "Capitaux permanents"],
  DI: ["Avances reçues des clients"],
  DJ: ["Fournisseurs", "Dettes fournisseurs"],
  DK: ["Dettes fiscales", "Dettes fiscales et sociales"],
  DM: ["Autres créditeurs"],
  DP: ["Passif circulant", "Total dettes circulantes"],
  DQ: ["Crédits d'escompte"],
  DR: ["Banques, découverts", "Découverts bancaires", "Banques, crédits de trésorerie"],
  DT: ["Trésorerie passif"],
  DZ: ["Total général", "Total passif", "Total du passif", "Total bilan", "Total bilan passif"],
  RB: ["Variation de stocks de marchandises"],
  XA: ["Marge brute sur marchandises"],
  TB: ["Production vendue"],
  TC: ["Prestations de services", "Services vendus"],
  XB: ["Chiffre d'affaires hors taxes", "Chiffre d'affaires net", "Total chiffre d'affaires"],
  TE: ["Production stockée"],
  TH: ["Autres produits d'exploitation"],
  TI: ["Transferts de charges"],
  RC: ["Achats de matières premières"],
  RG: ["Transport"],
  RJ: ["Autres charges d'exploitation"],
  RK: ["Frais de personnel"],
  XD: ["Excédent brut d'exploitation", "EBE"],
  TJ: ["Reprises de provisions", "Reprises d'amortissements et provisions"],
  RL: ["Dotations aux amortissements", "Dotations aux amortissements et provisions"],
  TK: ["Revenus financiers", "Produits financiers"],
  RM: ["Frais financiers", "Charges financières", "Charges d'intérêts"],
  XG: ["Résultat des activités ordinaires", "Résultat courant"],
  XH: ["Résultat hors activités ordinaires", "Résultat HAO"],
  RS: ["Impôt sur le résultat", "Impôt sur les bénéfices"],
  XI: ["Résultat net de l'exercice", "Résultat de l'exercice", "Bénéfice net"],
  ZA: ["Trésorerie nette au 1er janvier", "Trésorerie d'ouverture", "Trésorerie au début de l'exercice"],
  FA: ["Capacité d'autofinancement globale", "Capacité d'autofinancement", "CAFG"],
  FB: ["Variation de l'actif circulant HAO"],
  FC: ["Variation des stocks"],
  FD: ["Variation des créances"],
  FE: ["Variation du passif circulant"],
  ZB: ["Flux de trésorerie des activités opérationnelles"],
  FK: ["Augmentations de capital"],
  ZC: ["Flux de trésorerie des activités d'investissement"],
  ZF: ["Flux de trésorerie des activités de financement"],
  FP: ["Autres dettes financières"],
  FQ: ["Remboursements des emprunts", "Remboursements d'emprunts"],
  ZG: ["Variation de la trésorerie nette", "Variation de trésorerie"],
  ZH: ["Trésorerie nette au 31 décembre", "Trésorerie de clôture", "Trésorerie à la fin de l'exercice"],
};

const clean = (label: string) =>
  label
    .replace(/\([^)]*\)/g, " ")
    .replace(/^\s*(?:[IVX]+|[A-Z]|\d{1,2})\s*[.)–-]\s+/, " ")
    .replace(/[+−=]/g, " ");
const stems = (label: string) => [...new Set(contentStems(clean(label)))];

const CANDIDATES = POSTES.map((poste) => ({ code: poste.code, section: poste.section, forms: [poste.label, ...(ALIASES[poste.code] ?? [])].map(stems).filter((s) => s.length) }));

const overlap = (a: string[], b: string[]) => (2 * a.filter((s) => b.includes(s)).length) / (a.length + b.length);

const scoreFor = (label: string[], code: string) => Math.max(0, ...CANDIDATES.find((c) => c.code === code)!.forms.map((f) => overlap(label, f)));

/** Au-dessus : attribué. Entre les deux : proposé, l'étudiant confirme. En dessous : ligne non reconnue. */
const SURE = 0.85;
const POSSIBLE = 0.6;
const SAME_CODE = 0.35;

export interface LineMatch {
  code: string | null;
  /** Poste ressemblant, à confirmer par l'étudiant (jamais appliqué seul). */
  suggestion: string | null;
  /** Le code écrit dans le document désigne un autre poste que celui du libellé (ancien modèle d'états). */
  codeMismatch?: boolean;
}

export function matchLine(label: string, writtenCode: string | null, section: SectionId | null): LineMatch {
  const words = stems(label);
  const known = writtenCode ? POSTE_BY_CODE[writtenCode] : undefined;
  if (known && (!words.length || scoreFor(words, known.code) >= SAME_CODE)) return { code: known.code, suggestion: null };
  if (!words.length) return { code: null, suggestion: null };
  const ranked = CANDIDATES.filter((c) => !section || c.section === section)
    .map((c) => ({ code: c.code, score: Math.max(...c.forms.map((f) => overlap(words, f))) }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  if (!first || first.score < POSSIBLE) return { code: null, suggestion: null };
  // Deux postes aussi proches : seul l'étudiant peut trancher.
  if (first.score >= SURE && (!second || first.score - second.score >= 0.1)) return { code: first.code, suggestion: null, ...(known ? { codeMismatch: true } : {}) };
  return { code: null, suggestion: first.code };
}

/** Titre d'un état (« BILAN — ACTIF », « Compte de résultat »…), ou null. */
export function sectionOfTitle(text: string): SectionId | null {
  const t = fold(text);
  if (/flux de tresorerie|\btft\b|\btafire\b/.test(t)) return "tft";
  if (/compte de resultat|compte d'exploitation|\bcompte resultat\b/.test(t)) return "cr";
  const passif = /\bpassif\b/.test(t);
  const actif = /\bactif\b/.test(t);
  if (passif !== actif && (t.length <= 24 || /\bbilan\b/.test(t))) return passif ? "passif" : "actif";
  return null;
}
