import { readJson, teamHandler } from "@/lib/team/http";
import { applyBlockerAction } from "@/lib/team/services/blockers";
import type { BlockerActionInput } from "@/lib/team/validation";

/** PATCH : { action: resolve | assign | reopen, … } */
export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  applyBlockerAction(db, session.actor, params.id, (await readJson(request)) as BlockerActionInput),
);
