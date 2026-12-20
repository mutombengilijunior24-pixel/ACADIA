import { AuditAction, record } from "@/lib/team/audit";
import { forbidden } from "@/lib/team/errors";
import { teamHandler } from "@/lib/team/http";
import { canConfigure } from "@/lib/team/rbac";
import { seedCompanyGoals, seedConfiguration } from "@/lib/team/seedConfig";

/** POST : ajoute les objectifs d'entreprise 2026–2027 et les cibles par université (CEO, sans doublon). */
export const POST = teamHandler(async ({ db, session }) => {
  if (!canConfigure(session.actor)) throw forbidden();
  await seedConfiguration(db);
  const result = await seedCompanyGoals(db);
  await record(db, { actorId: session.actor.id, action: AuditAction.CONFIG_UPDATED, entityType: "Goal", entityId: "company-goals", metadata: result });
  return result;
});
