import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { createMission, listMissions } from "@/lib/team/services/missions";
import { missionFilterSchema, type CreateMissionInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) =>
  listMissions(db, session.actor, missionFilterSchema.parse(searchParam(request, "filter")), session.org),
);

export const POST = teamHandler(async ({ db, session, request }) =>
  createMission(db, session.actor, (await readJson(request)) as CreateMissionInput),
);
