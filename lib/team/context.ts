import type { DbClient } from "@/lib/team/db";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/team/dates";
import { notFound } from "@/lib/team/errors";
import type { Actor, MemberRef } from "@/lib/team/rbac";

/**
 * Chargement des acteurs et des références de membres pour les vérifications RBAC.
 * Indépendant de Next.js : utilisable dans les routes, les pages et les tests.
 */

export async function loadActor(db: DbClient, memberId: string): Promise<Actor | null> {
  const member = await db.member.findUnique({
    where: { id: memberId },
    select: {
      id: true,
      role: true,
      active: true,
      memberships: { select: { teamId: true, isLead: true } },
    },
  });

  if (!member || !member.active) return null;

  return {
    id: member.id,
    role: member.role,
    teamIds: member.memberships.map((membership) => membership.teamId),
    leadTeamIds: member.memberships.filter((membership) => membership.isLead).map((membership) => membership.teamId),
  };
}

export async function loadMemberRef(db: DbClient, memberId: string): Promise<MemberRef | null> {
  const member = await db.member.findUnique({
    where: { id: memberId },
    select: { id: true, active: true, memberships: { select: { teamId: true } } },
  });
  if (!member) return null;
  return { id: member.id, teamIds: member.memberships.map((membership) => membership.teamId) };
}

export async function requireMemberRef(db: DbClient, memberId: string): Promise<MemberRef> {
  const ref = await loadMemberRef(db, memberId);
  if (!ref) throw notFound("Membre introuvable.");
  return ref;
}

/** Identifiants des membres des équipes dirigées par l'acteur. */
export async function managedMemberIds(db: DbClient, actor: Actor): Promise<string[]> {
  if (actor.leadTeamIds.length === 0) return [];
  const rows = await db.teamMember.findMany({
    where: { teamId: { in: actor.leadTeamIds } },
    select: { memberId: true },
    distinct: ["memberId"],
  });
  return rows.map((row) => row.memberId);
}

export type OrgContext = { timezone: string; weeklyReviewDay: number; currency: string; today: string };

export async function getOrgSettings(db: DbClient) {
  const settings = await db.orgSettings.findUnique({ where: { id: "acadia" } });
  return (
    settings ?? {
      id: "acadia",
      timezone: DEFAULT_TIMEZONE,
      weeklyReviewDay: 5,
      currency: "USD",
      updatedAt: new Date(0),
    }
  );
}

export async function getOrgContext(db: DbClient, now: Date = new Date()): Promise<OrgContext> {
  const settings = await getOrgSettings(db);
  return {
    timezone: settings.timezone,
    weeklyReviewDay: settings.weeklyReviewDay,
    currency: settings.currency,
    today: dayKey(now, settings.timezone),
  };
}
