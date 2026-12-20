import { readJson, teamHandler } from "@/lib/team/http";
import { createTeam } from "@/lib/team/services/members";
import type { CreateTeamInput } from "@/lib/team/validation";

export const POST = teamHandler(async ({ db, session, request }) =>
  createTeam(db, session.actor, (await readJson(request)) as CreateTeamInput),
);
