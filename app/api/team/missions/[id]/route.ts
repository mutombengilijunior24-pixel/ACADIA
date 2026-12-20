import { readJson, teamHandler } from "@/lib/team/http";
import { applyMissionAction, getMission } from "@/lib/team/services/missions";
import type { MissionActionInput } from "@/lib/team/validation";

export const GET = teamHandler<{ id: string }>(async ({ db, session, params }) =>
  getMission(db, session.actor, params.id, session.org),
);

/** PATCH : { action: update | addMember | removeMember | addMilestone | toggleMilestone, … } */
export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  applyMissionAction(db, session.actor, params.id, (await readJson(request)) as MissionActionInput),
);
