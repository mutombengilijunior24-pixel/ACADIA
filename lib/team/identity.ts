import { AuditAction, record } from "@/lib/team/audit";
import type { Db } from "@/lib/team/db";
import { seedConfiguration } from "@/lib/team/seedConfig";
import type { Member } from "@/lib/generated/team/client";

/**
 * Rattache une identité Supabase Auth à une personne du Team OS.
 *
 * Règles :
 * 1. Lien existant (authUserId) → la personne, si active.
 * 2. Première connexion : email vérifié correspondant à une personne créée par CEO/HR
 *    et pas encore liée → liaison.
 * 3. Amorçage : si AUCUNE personne n'existe et que l'email vérifié correspond à
 *    TEAM_OS_BOOTSTRAP_CEO_EMAIL → création du premier CEO.
 * Sinon : aucun accès (l'inscription Supabase seule ne donne aucun droit).
 * L'entrée par la session ACADIA est traitée à part : voir resolveAcadiaMember.
 */
export async function resolveMember(
  db: Db,
  identity: { authUserId: string; email: string; emailConfirmed: boolean },
  bootstrapCeoEmail: string | undefined = process.env.TEAM_OS_BOOTSTRAP_CEO_EMAIL,
) {
  const linked = await db.member.findUnique({ where: { authUserId: identity.authUserId } });
  if (linked) return linked.active ? linked : null;

  if (!identity.emailConfirmed) return null;
  const email = identity.email.trim().toLowerCase();

  // À la première connexion, le navigateur envoie souvent plusieurs requêtes simultanées :
  // chaque chemin ci-dessous est sûr en concurrence (une seule requête écrit, les autres relisent).
  const relink = async () => {
    const member = await db.member.findUnique({ where: { authUserId: identity.authUserId } });
    return member?.active ? member : null;
  };

  const invited = await db.member.findUnique({ where: { email } });
  if (invited) {
    if (!invited.active) return null;
    if (invited.authUserId) return invited.authUserId === identity.authUserId ? invited : null;
    return db.$transaction(async (tx) => {
      // Liaison conditionnelle : échoue silencieusement si une requête concurrente a déjà lié.
      const { count } = await tx.member.updateMany({
        where: { id: invited.id, authUserId: null },
        data: { authUserId: identity.authUserId },
      });
      if (count === 0) return null;
      const member = await tx.member.findUniqueOrThrow({ where: { id: invited.id } });
      await record(tx, {
        actorId: member.id,
        action: AuditAction.MEMBER_UPDATED,
        entityType: "Member",
        entityId: member.id,
        metadata: { linkedAuthUser: true },
      });
      return member;
    }).then((member) => member ?? relink());
  }

  const bootstrap = bootstrapCeoEmail?.trim().toLowerCase();
  if (bootstrap && bootstrap === email) return bootstrapFirstCeo(db, email, identity.authUserId, relink);

  return null;
}

/** Compte ACADIA connecté, tel que Team OS en a besoin pour décider. */
export type AcadiaAccount = { id: string; email: string; createdAt: Date; owner: boolean; staff: boolean };
export type AcadiaRefusal = "not_in_team" | "inactive" | "needs_approval";

/** Lien enregistré quand le CEO ou les RH autorisent un compte ACADIA précis. */
export const acadiaLink = (accountId: string) => `acadia:${accountId}`;

/**
 * Un compte ACADIA ouvre-t-il la fiche de ce membre ?
 * ACADIA ne vérifie pas les adresses à l'inscription : l'adresse seule ne suffit pas.
 * - propriétaire (rôle « admin ») ou administrateur de compte actif : choisis par le propriétaire ;
 * - compte qui existait déjà quand la personne a été ajoutée à l'équipe ;
 * - compte autorisé une fois par le CEO ou les RH (lien « acadia:<id> »).
 * Un compte créé après l'ajout pourrait être celui d'un imposteur : il attend l'autorisation.
 */
export function acadiaAccess(
  member: { active: boolean; createdAt: Date; authUserId: string | null },
  account: AcadiaAccount,
): "ok" | AcadiaRefusal {
  if (!member.active) return "inactive";
  if (member.authUserId === acadiaLink(account.id)) return "ok";
  if (account.owner || account.staff) return "ok";
  // Un autre compte ACADIA avait été autorisé (compte supprimé puis recréé) : nouvelle autorisation.
  if (member.authUserId?.startsWith("acadia:")) return "needs_approval";
  return account.createdAt.getTime() < member.createdAt.getTime() ? "ok" : "needs_approval";
}

/**
 * Entrée par la session ACADIA, avec le même mot de passe que sur ACADIA.
 * Le compte doit porter l'email d'une personne de l'équipe (voir acadiaAccess) ;
 * seul le propriétaire peut amorcer le premier CEO, avec l'email configuré.
 */
export async function resolveAcadiaMember(
  db: Db,
  account: AcadiaAccount,
  bootstrapCeoEmail: string | undefined = process.env.TEAM_OS_BOOTSTRAP_CEO_EMAIL,
): Promise<{ member: Member } | { refused: AcadiaRefusal }> {
  const email = account.email.trim().toLowerCase();
  const member = await db.member.findUnique({ where: { email } });
  if (member) {
    const access = acadiaAccess(member, account);
    return access === "ok" ? { member } : { refused: access };
  }

  const bootstrap = bootstrapCeoEmail?.trim().toLowerCase();
  if (account.owner && bootstrap && bootstrap === email) {
    const byEmail = async () => {
      const created = await db.member.findUnique({ where: { email } });
      return created?.active ? created : null;
    };
    const ceo = await bootstrapFirstCeo(db, email, null, byEmail);
    if (ceo) return { member: ceo };
  }
  return { refused: "not_in_team" };
}

/** Création du tout premier CEO, sûre en concurrence ; installe la configuration par défaut. */
async function bootstrapFirstCeo(db: Db, email: string, authUserId: string | null, reread: () => Promise<Member | null>) {
  try {
    const created = await db.$transaction(async (tx) => {
      if ((await tx.member.count()) > 0) return null;
      const member = await tx.member.create({
        data: { email, name: email.split("@")[0], role: "CEO", authUserId },
      });
      await record(tx, {
        actorId: member.id,
        action: AuditAction.MEMBER_ADDED,
        entityType: "Member",
        entityId: member.id,
        metadata: authUserId ? { bootstrap: true } : { bootstrap: true, via: "acadia" },
      });
      return member;
    });
    // Premier accès : réglages, KPI et tâches types par rôle, sans commande à lancer.
    if (created) await seedConfiguration(db);
    // Déjà amorcé (éventuellement par une requête concurrente de ce même compte) : on relit.
    return created ?? (await reread());
  } catch (error) {
    // Amorçage concurrent : la contrainte unique a garanti un seul CEO ; on relit celui créé.
    if ((error as { code?: string }).code === "P2002") return reread();
    throw error;
  }
}
