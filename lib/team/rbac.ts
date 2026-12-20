/**
 * RBAC du Team OS — politiques pures, vérifiées côté serveur par chaque service.
 *
 * Modèle :
 * - `role` est le rôle fonctionnel de la personne (CEO, CTO, HR, …).
 * - Les droits MANAGER viennent de `TeamMember.isLead` : un lead gère les
 *   membres des équipes qu'il dirige (et seulement celles-là).
 * - HR gère les personnes et l'organisation, sans jamais obtenir les droits CEO.
 */

export type TeamRoleValue =
  | "CEO"
  | "BRAND_CREATOR"
  | "BUSINESS_DEVELOPMENT"
  | "CTO"
  | "HR"
  | "MANAGER"
  | "MEMBER";

export type Actor = {
  id: string;
  role: TeamRoleValue;
  /** Équipes dont la personne est membre (lead inclus). */
  teamIds: string[];
  /** Équipes dont la personne est lead (droits MANAGER). */
  leadTeamIds: string[];
};

/** Cible « personne » d'une vérification : son id et ses équipes. */
export type MemberRef = { id: string; teamIds: string[] };

export const isCeo = (actor: Actor) => actor.role === "CEO";
export const isHr = (actor: Actor) => actor.role === "HR";
export const isCto = (actor: Actor) => actor.role === "CTO";
export const isLead = (actor: Actor) => actor.leadTeamIds.length > 0;

export function leadsTeam(actor: Actor, teamId: string | null | undefined): boolean {
  return !!teamId && actor.leadTeamIds.includes(teamId);
}

export function leadsAnyOf(actor: Actor, teamIds: string[]): boolean {
  return teamIds.some((teamId) => actor.leadTeamIds.includes(teamId));
}

// ------------------------------------------------------------
// Personnes
// ------------------------------------------------------------

/** Voir le profil, les tâches, résultats et rapports d'une personne. */
export function canSeeMember(actor: Actor, target: MemberRef): boolean {
  return actor.id === target.id || isCeo(actor) || isHr(actor) || leadsAnyOf(actor, target.teamIds);
}

/**
 * Piloter le travail d'une autre personne : assigner une tâche, traiter ses
 * blocages, valider ses preuves. HR n'a pas ce droit (pas de pilotage opérationnel).
 */
export function canManageWorkOf(actor: Actor, target: MemberRef): boolean {
  return isCeo(actor) || leadsAnyOf(actor, target.teamIds);
}

/** Agir sur ses propres tâches ou celles d'une personne pilotée. */
export function canActOnTaskOf(actor: Actor, assignee: MemberRef): boolean {
  return actor.id === assignee.id || canManageWorkOf(actor, assignee);
}

export function canManagePeople(actor: Actor): boolean {
  return isCeo(actor) || isHr(actor);
}

/** Attribuer un rôle : HR ne peut ni créer un CEO ni modifier un CEO. */
export function canAssignRole(
  actor: Actor,
  newRole: TeamRoleValue,
  currentRole: TeamRoleValue | null,
): boolean {
  if (isCeo(actor)) return true;
  if (!isHr(actor)) return false;
  return newRole !== "CEO" && currentRole !== "CEO";
}

export function canSeeTeamPage(actor: Actor): boolean {
  return isCeo(actor) || isHr(actor) || isLead(actor);
}

// ------------------------------------------------------------
// Administration & tableaux de bord
// ------------------------------------------------------------

export function canAccessCeoDashboard(actor: Actor): boolean {
  return isCeo(actor);
}

/** Templates, définitions KPI, réglages : CEO uniquement. */
export function canConfigure(actor: Actor): boolean {
  return isCeo(actor);
}

export function canGenerateForEveryone(actor: Actor): boolean {
  return isCeo(actor);
}

// ------------------------------------------------------------
// Objectifs
// ------------------------------------------------------------

export type GoalScopeValue = "COMPANY" | "TEAM" | "ROLE" | "INDIVIDUAL" | "CAMPAIGN" | "MISSION";

export type GoalRef = {
  scope: GoalScopeValue;
  teamId: string | null;
  role: TeamRoleValue | null;
  owner: MemberRef | null;
};

/** Les objectifs d'entreprise, de campagne et de mission sont visibles par toute l'équipe. */
export function canSeeGoal(actor: Actor, goal: GoalRef): boolean {
  if (isCeo(actor) || isHr(actor)) return true;
  switch (goal.scope) {
    case "COMPANY":
    case "CAMPAIGN":
    case "MISSION":
      return true;
    case "ROLE":
      return goal.role === actor.role;
    case "TEAM":
      return !!goal.teamId && actor.teamIds.includes(goal.teamId);
    case "INDIVIDUAL":
      return !!goal.owner && canSeeMember(actor, goal.owner);
  }
}

/** Créer / modifier la définition d'un objectif. */
export function canWriteGoal(actor: Actor, goal: GoalRef): boolean {
  if (isCeo(actor)) return true;
  switch (goal.scope) {
    case "COMPANY":
    case "CAMPAIGN":
    case "ROLE":
    case "MISSION":
      return false;
    case "TEAM":
      return leadsTeam(actor, goal.teamId);
    case "INDIVIDUAL":
      if (!goal.owner) return false;
      return goal.owner.id === actor.id || canManageWorkOf(actor, goal.owner);
  }
}

// ------------------------------------------------------------
// Missions
// ------------------------------------------------------------

export type MissionRef = {
  ownerId: string;
  memberIds: string[];
  /** Équipes de toutes les personnes participantes (propriétaire inclus). */
  participantTeamIds: string[];
};

export function canCreateMission(actor: Actor): boolean {
  return isCeo(actor) || isLead(actor);
}

export function canSeeMission(actor: Actor, mission: MissionRef): boolean {
  return (
    isCeo(actor) ||
    isCto(actor) ||
    mission.ownerId === actor.id ||
    mission.memberIds.includes(actor.id) ||
    leadsAnyOf(actor, mission.participantTeamIds)
  );
}

export function canEditMission(actor: Actor, mission: Pick<MissionRef, "ownerId">): boolean {
  return isCeo(actor) || mission.ownerId === actor.id;
}

// ------------------------------------------------------------
// Blocages
// ------------------------------------------------------------

export type BlockerRef = {
  reporter: MemberRef;
  responsibleId: string | null;
};

export function canSeeBlocker(actor: Actor, blocker: BlockerRef): boolean {
  return (
    isCeo(actor) ||
    blocker.reporter.id === actor.id ||
    blocker.responsibleId === actor.id ||
    leadsAnyOf(actor, blocker.reporter.teamIds)
  );
}

export function canResolveBlocker(actor: Actor, blocker: BlockerRef): boolean {
  return (
    isCeo(actor) ||
    blocker.responsibleId === actor.id ||
    blocker.reporter.id === actor.id ||
    leadsAnyOf(actor, blocker.reporter.teamIds)
  );
}

export function canReassignBlocker(actor: Actor, blocker: BlockerRef): boolean {
  return isCeo(actor) || leadsAnyOf(actor, blocker.reporter.teamIds);
}

// ------------------------------------------------------------
// Preuves
// ------------------------------------------------------------

/** Valider une preuve : pilote de la personne, jamais sa propre preuve. */
export function canValidateEvidence(
  actor: Actor,
  evidence: { addedById: string },
  assignee: MemberRef,
): boolean {
  if (evidence.addedById === actor.id || assignee.id === actor.id) return false;
  return canManageWorkOf(actor, assignee);
}

// ------------------------------------------------------------
// KPI
// ------------------------------------------------------------

export type KpiCategoryValue = "BUSINESS" | "MARKETING" | "PARTNERSHIPS" | "PRODUCT" | "TEAM";

const CATEGORY_OWNERS: Record<KpiCategoryValue, TeamRoleValue[]> = {
  BUSINESS: [],
  MARKETING: ["BRAND_CREATOR"],
  PARTNERSHIPS: ["BUSINESS_DEVELOPMENT"],
  PRODUCT: ["CTO"],
  TEAM: ["HR"],
};

/**
 * Les recettes réelles ne sont montrées qu'au CEO, comme dans la console ACADIA.
 * Le nombre de payants et les inscriptions restent visibles par toute l'équipe.
 */
export const REVENUE_KPIS: readonly string[] = ["revenue_total", "average_revenue_per_payer"];

export function canSeeKpi(actor: Actor, kpiKey: string | null | undefined): boolean {
  return isCeo(actor) || !kpiKey || !REVENUE_KPIS.includes(kpiKey);
}

/** Saisir une valeur KPI : CEO, ou le rôle propriétaire de la catégorie. */
export function canRecordKpi(actor: Actor, category: KpiCategoryValue): boolean {
  return isCeo(actor) || CATEGORY_OWNERS[category].includes(actor.role);
}

// ------------------------------------------------------------
// Revues
// ------------------------------------------------------------

export type ReviewScope = { kind: "member"; memberId: string } | { kind: "team"; teamId: string } | { kind: "company" };

export function canWriteReview(actor: Actor, scope: ReviewScope): boolean {
  switch (scope.kind) {
    case "member":
      return scope.memberId === actor.id;
    case "team":
      return isCeo(actor) || leadsTeam(actor, scope.teamId);
    case "company":
      return isCeo(actor);
  }
}

export function canSeeReview(actor: Actor, scope: ReviewScope, author: MemberRef | null): boolean {
  switch (scope.kind) {
    case "member":
      return !!author && canSeeMember(actor, author);
    case "team":
      return isCeo(actor) || isHr(actor) || actor.teamIds.includes(scope.teamId);
    case "company":
      return true;
  }
}

export function reviewScopeKey(scope: ReviewScope): string {
  switch (scope.kind) {
    case "member":
      return `member:${scope.memberId}`;
    case "team":
      return `team:${scope.teamId}`;
    case "company":
      return "company";
  }
}

export function parseReviewScopeKey(key: string): ReviewScope | null {
  if (key === "company") return { kind: "company" };
  const [kind, id] = key.split(":");
  if (!id) return null;
  if (kind === "member") return { kind: "member", memberId: id };
  if (kind === "team") return { kind: "team", teamId: id };
  return null;
}
