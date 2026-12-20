import { readJson, teamHandler } from "@/lib/team/http";
import { getGoal, updateGoal } from "@/lib/team/services/goals";
import type { UpdateGoalInput } from "@/lib/team/validation";

export const GET = teamHandler<{ id: string }>(async ({ db, session, params }) =>
  getGoal(db, session.actor, params.id, session.org),
);

export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  updateGoal(db, session.actor, params.id, (await readJson(request)) as UpdateGoalInput),
);
