import type { KpiAggregation, KpiCategory, Recurrence, TaskPriority, TeamRole } from "@/lib/generated/team/enums";

/**
 * Configuration par défaut du Team OS (seed).
 *
 * Ce ne sont PAS des règles métier codées en dur : ces valeurs sont copiées en base
 * à l'initialisation puis modifiées depuis /team/admin, sans toucher au code.
 * Aucune donnée de résultat ni utilisateur fictif.
 */

export type DefaultKpi = {
  key: string;
  name: string;
  category: KpiCategory;
  unit?: string;
  aggregation?: KpiAggregation;
  lowerIsBetter?: boolean;
};

export const DEFAULT_KPIS: DefaultKpi[] = [
  // BUSINESS — valeurs journalières (SUM) : le cumul est la somme.
  { key: "users_total", name: "Nouveaux utilisateurs", category: "BUSINESS" },
  { key: "users_activated", name: "Utilisateurs activés", category: "BUSINESS" },
  { key: "paying_users", name: "Nouveaux payants", category: "BUSINESS" },
  { key: "revenue_total", name: "Chiffre d'affaires", category: "BUSINESS", unit: "USD" },
  { key: "average_revenue_per_payer", name: "Revenu moyen par payant", category: "BUSINESS", unit: "USD", aggregation: "LAST" },
  { key: "repeat_purchase_rate", name: "Taux de réachat", category: "BUSINESS", unit: "%", aggregation: "LAST" },
  { key: "institutions_reached", name: "Établissements touchés", category: "BUSINESS" },
  { key: "masterclasses", name: "Masterclass réalisées", category: "BUSINESS" },

  // MARKETING
  { key: "views", name: "Vues (canaux ACADIA)", category: "MARKETING" },
  { key: "partner_views", name: "Vues partenaires", category: "MARKETING" },
  { key: "impressions", name: "Impressions", category: "MARKETING" },
  { key: "reach", name: "Portée", category: "MARKETING" },
  { key: "content_published", name: "Contenus publiés", category: "MARKETING" },
  { key: "qualified_leads", name: "Leads qualifiés", category: "MARKETING" },
  { key: "profile_visits", name: "Visites de profil", category: "MARKETING" },
  { key: "clicks", name: "Clics", category: "MARKETING" },
  { key: "registrations", name: "Inscriptions", category: "MARKETING" },
  { key: "activation_rate", name: "Taux d'activation", category: "MARKETING", unit: "%", aggregation: "LAST" },
  { key: "hooks", name: "Hooks trouvés", category: "MARKETING" },
  { key: "videos", name: "Vidéos produites", category: "MARKETING" },
  { key: "clips", name: "Clips / adaptations", category: "MARKETING" },
  { key: "creative_tests", name: "Variations créatives testées", category: "MARKETING" },
  { key: "creator_contacts", name: "Créateurs contactés", category: "MARKETING" },

  // PARTNERSHIPS
  { key: "new_prospects", name: "Nouveaux prospects", category: "PARTNERSHIPS" },
  { key: "followups", name: "Follow-ups", category: "PARTNERSHIPS" },
  { key: "calls", name: "Appels", category: "PARTNERSHIPS" },
  { key: "meetings", name: "Rendez-vous", category: "PARTNERSHIPS" },
  { key: "proposals", name: "Propositions", category: "PARTNERSHIPS" },
  { key: "partnerships_advanced", name: "Partenariats avancés", category: "PARTNERSHIPS" },
  { key: "partnerships_signed", name: "Partenariats signés", category: "PARTNERSHIPS" },
  { key: "market_conversations", name: "Conversations marché", category: "PARTNERSHIPS" },

  // PRODUCT
  { key: "uptime", name: "Disponibilité", category: "PRODUCT", unit: "%", aggregation: "LAST" },
  { key: "critical_errors", name: "Erreurs critiques", category: "PRODUCT", lowerIsBetter: true },
  { key: "open_bugs", name: "Bugs ouverts", category: "PRODUCT", aggregation: "LAST", lowerIsBetter: true },
  { key: "resolved_bugs", name: "Bugs résolus", category: "PRODUCT" },
  { key: "latency", name: "Latence p95", category: "PRODUCT", unit: "ms", aggregation: "LAST", lowerIsBetter: true },
  { key: "successful_flows", name: "Parcours réussis", category: "PRODUCT" },
  { key: "failed_flows", name: "Parcours échoués", category: "PRODUCT", lowerIsBetter: true },
  { key: "scientific_incidents", name: "Incidents scientifiques critiques", category: "PRODUCT", lowerIsBetter: true },
  { key: "tests_verified", name: "Cas / tests vérifiés", category: "PRODUCT" },
];

export type DefaultTemplate = {
  role: TeamRole;
  title: string;
  frequency: Recurrence;
  target?: number;
  metricKey?: string;
  priority?: TaskPriority;
  required?: boolean;
  evidenceRequired?: boolean;
  description?: string;
  expectedOutput?: string;
  expectedOutcome?: string;
};

export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  // CEO — quotidien
  { role: "CEO", frequency: "DAILY", title: "Conversations marché approfondies", target: 3, metricKey: "market_conversations", priority: "P1_CRITICAL", expectedOutput: "Apprentissages notés", expectedOutcome: "Opportunités qualifiées" },
  { role: "CEO", frequency: "DAILY", title: "Follow-ups stratégiques", target: 5, metricKey: "followups", priority: "P2_HIGH" },
  { role: "CEO", frequency: "DAILY", title: "Rendez-vous stratégiques", target: 2, metricKey: "meetings", priority: "P2_HIGH" },
  { role: "CEO", frequency: "DAILY", title: "Collecter une preuve utilisateur", priority: "P2_HIGH", evidenceRequired: true },
  { role: "CEO", frequency: "DAILY", title: "Prendre une décision ou lever un blocage", priority: "P1_CRITICAL" },
  { role: "CEO", frequency: "DAILY", title: "20 min de revue du dashboard", priority: "P3_NORMAL" },
  // CEO — hebdomadaire
  { role: "CEO", frequency: "WEEKLY", title: "Faire avancer réellement un partenariat", priority: "P1_CRITICAL", expectedOutcome: "1 partenariat avancé" },
  { role: "CEO", frequency: "WEEKLY", title: "Publier un contenu fondateur de fond", priority: "P2_HIGH", evidenceRequired: true },
  { role: "CEO", frequency: "WEEKLY", title: "Prendre une décision stratégique majeure", priority: "P1_CRITICAL" },

  // BRAND_CREATOR — quotidien
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Hooks", target: 5, metricKey: "hooks", priority: "P2_HIGH" },
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Vidéos produites", target: 2, metricKey: "videos", priority: "P1_CRITICAL", evidenceRequired: true, expectedOutput: "2 vidéos publiées", expectedOutcome: "Vues et inscriptions" },
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Clips / adaptations", target: 5, metricKey: "clips", priority: "P2_HIGH" },
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Variations créatives testées", target: 3, metricKey: "creative_tests", priority: "P3_NORMAL" },
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Créateurs / influenceurs contactés", target: 5, metricKey: "creator_contacts", priority: "P2_HIGH" },
  { role: "BRAND_CREATOR", frequency: "DAILY", title: "Analyser les performances des contenus", priority: "P3_NORMAL" },
  // BRAND_CREATOR — hebdomadaire
  { role: "BRAND_CREATOR", frequency: "WEEKLY", title: "Produire 1 contenu long", priority: "P2_HIGH", evidenceRequired: true },
  { role: "BRAND_CREATOR", frequency: "WEEKLY", title: "Identifier une nouvelle créative gagnante", priority: "P2_HIGH", expectedOutcome: "1 créative gagnante" },

  // BUSINESS_DEVELOPMENT — quotidien
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Nouveaux prospects qualifiés", target: 10, metricKey: "new_prospects", priority: "P1_CRITICAL" },
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Follow-ups", target: 5, metricKey: "followups", priority: "P2_HIGH" },
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Appels", target: 3, metricKey: "calls", priority: "P2_HIGH" },
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Rendez-vous", target: 2, metricKey: "meetings", priority: "P1_CRITICAL", expectedOutcome: "Partenariat avancé" },
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Messages de suivi / remerciement", target: 3, priority: "P3_NORMAL" },
  { role: "BUSINESS_DEVELOPMENT", frequency: "DAILY", title: "Proposition commerciale (si pertinent)", metricKey: "proposals", priority: "P3_NORMAL", required: false },
  // BUSINESS_DEVELOPMENT — hebdomadaire
  { role: "BUSINESS_DEVELOPMENT", frequency: "WEEKLY", title: "Partenariats avancés", target: 2, metricKey: "partnerships_advanced", priority: "P1_CRITICAL" },

  // CTO — quotidien
  { role: "CTO", frequency: "DAILY", title: "Monitoring système", priority: "P1_CRITICAL" },
  { role: "CTO", frequency: "DAILY", title: "Avancer une priorité produit", priority: "P1_CRITICAL", evidenceRequired: true },
  { role: "CTO", frequency: "DAILY", title: "Cas / tests vérifiés", target: 5, metricKey: "tests_verified", priority: "P2_HIGH" },
  { role: "CTO", frequency: "DAILY", title: "Reproduire / vérifier un problème utilisateur", priority: "P2_HIGH", required: false },
  { role: "CTO", frequency: "DAILY", title: "Vérifier l'absence de régression critique", priority: "P1_CRITICAL" },
  // CTO — hebdomadaire
  { role: "CTO", frequency: "WEEKLY", title: "Livrer un incrément produit cohérent", priority: "P1_CRITICAL", evidenceRequired: true },
  { role: "CTO", frequency: "WEEKLY", title: "Tests / build / typecheck verts avant release", priority: "P1_CRITICAL" },
  { role: "CTO", frequency: "WEEKLY", title: "Revue performance", priority: "P2_HIGH" },
  { role: "CTO", frequency: "WEEKLY", title: "Revue sécurité", priority: "P2_HIGH" },
  { role: "CTO", frequency: "WEEKLY", title: "Démonstration produit", priority: "P2_HIGH" },

  // HR — quotidien
  { role: "HR", frequency: "DAILY", title: "Check-ins individuels", target: 2, priority: "P2_HIGH" },
  { role: "HR", frequency: "DAILY", title: "Actions recrutement / talent", target: 3, priority: "P2_HIGH" },
  { role: "HR", frequency: "DAILY", title: "Action administrative", priority: "P3_NORMAL" },
  { role: "HR", frequency: "DAILY", title: "Action culture / reconnaissance", priority: "P3_NORMAL" },
  { role: "HR", frequency: "DAILY", title: "Documentation interne à jour", priority: "P3_NORMAL" },
  // HR — hebdomadaire
  { role: "HR", frequency: "WEEKLY", title: "Une amélioration du fonctionnement interne", priority: "P2_HIGH" },
  { role: "HR", frequency: "WEEKLY", title: "Une action de montée en compétence", priority: "P2_HIGH" },
];

/**
 * Objectifs ACADIA 2026–2027 fournis par la direction (valeurs réelles, configurables).
 * Seedés uniquement avec SEED_COMPANY_GOALS=1.
 */
export const COMPANY_GOALS_2026_2027 = [
  { title: "10 000 utilisateurs", metricKey: "users_total", target: 10_000, start: "2026-10-01", end: "2027-09-30" },
  { title: "1 000 utilisateurs payants", metricKey: "paying_users", target: 1_000, start: "2026-10-01", end: "2027-09-30" },
  { title: "20 000 $ de CA cumulé minimum", metricKey: "revenue_total", target: 20_000, unit: "USD", start: "2026-10-01", end: "2027-09-30" },
  { title: "1 000 000 de vues sur les canaux ACADIA", metricKey: "views", target: 1_000_000, start: "2026-10-01", end: "2027-09-30" },
  { title: "10 000 000 de vues cumulées via partenaires", metricKey: "partner_views", target: 10_000_000, start: "2026-10-01", end: "2027-09-30" },
  { title: "10 Masterclass", metricKey: "masterclasses", target: 10, start: "2026-10-01", end: "2027-06-30" },
  { title: "30+ établissements touchés", metricKey: "institutions_reached", target: 30, start: "2026-10-01", end: "2027-09-30" },
  { title: "0 incident scientifique critique", metricKey: "scientific_incidents", target: 0, direction: "AT_MOST" as const, start: "2026-10-01", end: "2027-09-30" },
];

export const UNIVERSITY_TARGETS = [
  { segment: "UNILU", population: 3_000, paying: 450 },
  { segment: "UPL", population: 2_000, paying: 300 },
  { segment: "UNIKOL", population: 500, paying: 100 },
  { segment: "UNH", population: 500, paying: 100 },
  { segment: "UDBL", population: 200, paying: 50 },
];
