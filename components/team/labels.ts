/** Libellés français des valeurs du Team OS (utilisables côté client). */

export const ROLE_LABELS: Record<string, string> = {
  CEO: "CEO",
  BRAND_CREATOR: "Brand Creator",
  BUSINESS_DEVELOPMENT: "Business Development",
  CTO: "CTO",
  HR: "RH",
  MANAGER: "Manager",
  MEMBER: "Membre",
};

export const TASK_STATUS_LABELS: Record<string, string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  BLOCKED: "Bloquée",
  COMPLETED: "Terminée",
  CANCELLED: "Annulée",
};

export const PRIORITY_LABELS: Record<string, string> = {
  P1_CRITICAL: "P1",
  P2_HIGH: "P2",
  P3_NORMAL: "P3",
};

export const MISSION_STATUS_LABELS: Record<string, string> = {
  PLANNED: "Planifiée",
  ACTIVE: "Active",
  AT_RISK: "À risque",
  BLOCKED: "Bloquée",
  COMPLETED: "Terminée",
  CANCELLED: "Annulée",
};

export const BLOCKER_PRIORITY_LABELS: Record<string, string> = {
  CRITICAL: "Critique",
  HIGH: "Haute",
  NORMAL: "Normale",
};

export const GOAL_SCOPE_LABELS: Record<string, string> = {
  COMPANY: "Entreprise",
  TEAM: "Équipe",
  ROLE: "Rôle",
  INDIVIDUAL: "Individuel",
  CAMPAIGN: "Campagne",
  MISSION: "Mission",
};

export const GOAL_PERIOD_LABELS: Record<string, string> = {
  YEAR: "Année",
  QUARTER: "Trimestre",
  MONTH: "Mois",
  WEEK: "Semaine",
  DAY: "Jour",
};

export const HEALTH_LABELS: Record<string, string> = {
  ON_TRACK: "Dans le rythme",
  AT_RISK: "À risque",
  OFF_TRACK: "En retard",
  DONE: "Atteint",
  NONE: "Non mesuré",
};

export const EVIDENCE_LABELS: Record<string, string> = {
  LINK: "Lien",
  FILE: "Fichier (lien)",
  IMAGE: "Image (lien)",
  NOTE: "Note",
  CRM_RECORD: "Fiche CRM",
  PRODUCT_RECORD: "Trace produit",
  ANALYTICS_RECORD: "Trace analytics",
};

export const RECURRENCE_LABELS: Record<string, string> = {
  ONCE: "Ponctuelle",
  DAILY: "Quotidienne",
  WEEKLY: "Hebdomadaire",
  MONTHLY: "Mensuelle",
};

export const KPI_CATEGORY_LABELS: Record<string, string> = {
  BUSINESS: "Business",
  MARKETING: "Marketing",
  PARTNERSHIPS: "Partenariats",
  PRODUCT: "Produit",
  TEAM: "Équipe",
};

export type Tone = "neutral" | "blue" | "green" | "yellow" | "orange" | "red";

export function taskStatusTone(status: string): Tone {
  switch (status) {
    case "COMPLETED":
      return "green";
    case "BLOCKED":
      return "red";
    case "IN_PROGRESS":
      return "blue";
    default:
      return "neutral";
  }
}

export function missionStatusTone(status: string): Tone {
  switch (status) {
    case "COMPLETED":
      return "green";
    case "BLOCKED":
      return "red";
    case "AT_RISK":
      return "orange";
    case "ACTIVE":
      return "blue";
    default:
      return "neutral";
  }
}

export function healthTone(health: string): Tone {
  switch (health) {
    case "ON_TRACK":
    case "DONE":
      return "green";
    case "AT_RISK":
      return "orange";
    case "OFF_TRACK":
      return "red";
    default:
      return "neutral";
  }
}

export function bandTone(band: string): Tone {
  switch (band) {
    case "GREEN":
      return "green";
    case "YELLOW":
      return "yellow";
    case "RED":
      return "red";
    default:
      return "neutral";
  }
}

export function priorityTone(priority: string): Tone {
  if (priority === "P1_CRITICAL" || priority === "CRITICAL") return "red";
  if (priority === "P2_HIGH" || priority === "HIGH") return "orange";
  return "neutral";
}
