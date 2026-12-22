import { acadiaAccountsByEmail } from "@/lib/server/team/acadiaAccounts";
import { notFound } from "@/lib/team/errors";
import { teamHandler } from "@/lib/team/http";
import { approveAcadiaAccount } from "@/lib/team/services/members";

/** Autoriser une fois le compte ACADIA d'un membre, créé après son ajout à l'équipe (CEO ou RH). */
export const POST = teamHandler<{ id: string }>(async ({ db, session, params }) => {
  const member = await db.member.findUnique({ where: { id: params.id }, select: { email: true } });
  if (!member) throw notFound("Membre introuvable.");
  const account = (await acadiaAccountsByEmail([member.email])).get(member.email);
  if (!account) throw notFound("Aucun compte ACADIA n'utilise cette adresse.");
  return approveAcadiaAccount(db, session.actor, params.id, account.id);
});
