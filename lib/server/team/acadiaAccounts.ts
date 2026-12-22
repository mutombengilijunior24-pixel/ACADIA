// ============================================================
// ACADIA — COMPTES ACADIA DES MEMBRES DU TEAM OS
//
// Lecture seule de la base d'ACADIA : quels comptes portent les adresses
// des membres, pour savoir qui peut entrer avec son compte ACADIA.
// Jamais de mot de passe ni d'autre donnée personnelle.
// ============================================================

import { prisma } from "@/lib/server/db/prisma";
import type { AcadiaAccount } from "@/lib/team/identity";

export async function acadiaAccountsByEmail(emails: string[]): Promise<Map<string, AcadiaAccount>> {
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()))];
  if (!wanted.length) return new Map();
  const rows = await prisma.user.findMany({
    where: { email: { in: wanted } },
    select: { id: true, email: true, createdAt: true, role: true, accountAdmin: { select: { active: true } } },
  });
  return new Map(
    rows.map((row) => [
      row.email,
      { id: row.id, email: row.email, createdAt: row.createdAt, owner: row.role === "admin", staff: row.role !== "admin" && row.accountAdmin?.active === true },
    ]),
  );
}
