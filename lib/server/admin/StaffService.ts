// ============================================================
// ACADIA — ÉQUIPE D'ADMINISTRATION
//
// Deux niveaux :
//  - le propriétaire (rôle « admin », attribué uniquement en base) :
//    prix, numéros Mobile Money, comptes gratuits, administrateurs ;
//  - les administrateurs de compte (table AccountAdmin), ajoutés par le
//    propriétaire : confirmer les paiements, traiter les demandes.
//
// Un administrateur de compte garde son rôle d'étudiant ou de directeur.
// Son téléphone n'est montré aux étudiants que si la case est cochée.
// ============================================================

import { AccessError } from "@/lib/server/billing/AccessService";
import { logAudit } from "@/lib/server/audit/AuditLog";
import { prisma } from "@/lib/server/db/prisma";
import type { StoredUser } from "@/lib/auth/AuthTypes";
import { forbidden, getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export interface StaffRow {
  id: string;
  userId: string;
  email: string;
  accountName: string;
  displayName: string;
  phone: string;
  showAsContact: boolean;
  active: boolean;
  createdAt: string;
}

export async function isAccountAdmin(userId: string): Promise<boolean> {
  return (await prisma.accountAdmin.findUnique({ where: { userId }, select: { active: true } }))?.active === true;
}

/** Garde des routes de l'équipe : propriétaire ou administrateur de compte actif. */
export async function requireStaff(): Promise<{ user: StoredUser; owner: boolean } | { response: Response }> {
  const user = await getSessionUser();
  if (!user) return { response: unauthorized() };
  if (user.role === "admin") return { user, owner: true };
  if (await isAccountAdmin(user.id)) return { user, owner: false };
  return { response: forbidden("Accès réservé aux administrateurs.", { actorId: user.id, entityType: "Admin" }) };
}

export async function listStaff(): Promise<StaffRow[]> {
  const rows = await prisma.accountAdmin.findMany({ orderBy: { createdAt: "asc" }, include: { user: { select: { email: true, firstName: true, lastName: true } } } });
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    email: r.user.email,
    accountName: `${r.user.firstName} ${r.user.lastName ?? ""}`.trim(),
    displayName: r.displayName,
    phone: r.phone,
    showAsContact: r.showAsContact,
    active: r.active,
    createdAt: r.createdAt.toISOString(),
  }));
}

export interface StaffInput {
  userId: string;
  displayName: string;
  phone: string;
  showAsContact: boolean;
  active: boolean;
}

export async function saveStaff(ownerId: string, input: StaffInput): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) throw new AccessError("not_found", "Compte introuvable : la personne doit d'abord créer un compte ACADIA.");
  const { userId, ...data } = input;
  await prisma.accountAdmin.upsert({ where: { userId }, create: { userId, ...data, createdById: ownerId }, update: data });
  await logAudit({ actorId: ownerId, action: "ACCOUNT_ADMIN_SAVED", entityType: "AccountAdmin", entityId: userId, metadata: { active: input.active, showAsContact: input.showAsContact } });
}

export async function removeStaff(ownerId: string, userId: string): Promise<void> {
  const { count } = await prisma.accountAdmin.deleteMany({ where: { userId } });
  if (!count) throw new AccessError("not_found", "Cette personne n'est pas administrateur.");
  await logAudit({ actorId: ownerId, action: "ACCOUNT_ADMIN_REMOVED", entityType: "AccountAdmin", entityId: userId });
}
