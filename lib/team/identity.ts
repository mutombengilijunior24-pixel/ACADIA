import { AuditAction, record } from "@/lib/team/audit";
import type { Db } from "@/lib/team/db";
import { seedConfiguration } from "@/lib/team/seedConfig";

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
  if (bootstrap && bootstrap === email) {
    try {
      const created = await db.$transaction(async (tx) => {
        if ((await tx.member.count()) > 0) return null;
        const member = await tx.member.create({
          data: { email, name: email.split("@")[0], role: "CEO", authUserId: identity.authUserId },
        });
        await record(tx, {
          actorId: member.id,
          action: AuditAction.MEMBER_ADDED,
          entityType: "Member",
          entityId: member.id,
          metadata: { bootstrap: true },
        });
        return member;
      });
      // Premier accès : réglages, KPI et tâches types par rôle, sans commande à lancer.
      if (created) await seedConfiguration(db);
      // Déjà amorcé (éventuellement par une requête concurrente de ce même compte) : on relit.
      return created ?? (await relink());
    } catch (error) {
      // Amorçage concurrent : la contrainte unique a garanti un seul CEO ; on relit celui créé.
      if ((error as { code?: string }).code === "P2002") return relink();
      throw error;
    }
  }

  return null;
}
