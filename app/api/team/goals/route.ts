import { GoalPeriod } from "@/lib/generated/team/enums";
import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { createGoal, listGoals } from "@/lib/team/services/goals";
import type { CreateGoalInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) => {
  const period = searchParam(request, "period");
  return listGoals(db, session.actor, session.org, {
    period: period && period in GoalPeriod ? (period as GoalPeriod) : undefined,
    activeOnly: searchParam(request, "active") === "1",
  });
});

export const POST = teamHandler(async ({ db, session, request }) =>
  createGoal(db, session.actor, (await readJson(request)) as CreateGoalInput),
);
