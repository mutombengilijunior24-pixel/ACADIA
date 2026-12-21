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

/**
 * Entrée par la session ACADIA, sans second mot de passe.
 * ACADIA ne vérifie pas les adresses à l'inscription : seuls les comptes choisis par
 * le propriétaire passent ici (lui-même, rôle « admin », ou un administrateur de compte
 * actif ajouté dans la console). Le compte doit porter l'email d'une personne de l'équipe ;
 * seul le propriétaire peut amorcer le premier CEO, avec l'email configuré.
 */
export async function resolveAcadiaMember(
  db: Db,
  account: { email: string; owner: boolean },
  bootstrapCeoEmail: string | undefined = process.env.TEAM_OS_BOOTSTRAP_CEO_EMAIL,
) {
  const email = account.email.trim().toLowerCase();
  const byEmail = async () => {
    const member = await db.member.findUnique({ where: { email } });
    return member?.active ? member : null;
  };

  const existing = await db.member.findUnique({ where: { email } });
  if (existing) return existing.active ? existing : null;

  const bootstrap = bootstrapCeoEmail?.trim().toLowerCase();
  if (account.owner && bootstrap && bootstrap === email) return bootstrapFirstCeo(db, email, null, byEmail);
  return null;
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
