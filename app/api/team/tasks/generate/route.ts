import { forbidden } from "@/lib/team/errors";
import { readJson, teamHandler } from "@/lib/team/http";
import { canGenerateForEveryone } from "@/lib/team/rbac";
import { generateTasksForEveryone, generateTasksForMember } from "@/lib/team/services/tasks";

/** Génération idempotente des tâches récurrentes : soi-même, ou toute l'équipe (CEO). */
export const POST = teamHandler(async ({ db, session, request }) => {
  const body = (await readJson(request).catch(() => ({}))) as { everyone?: boolean } | null;
  if (body?.everyone) {
    if (!canGenerateForEveryone(session.actor)) throw forbidden();
    return generateTasksForEveryone(db, session.org, session.actor.id);
  }
  return generateTasksForMember(db, session.actor.id, session.org);
});
