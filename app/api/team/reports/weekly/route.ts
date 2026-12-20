import { isoWeekKey } from "@/lib/team/dates";
import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { listWeeklyReviews, submitWeeklyReview } from "@/lib/team/services/reports";
import { weekKeySchema, type WeeklyReviewInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) => {
  const week = weekKeySchema.catch(isoWeekKey(session.org.today)).parse(searchParam(request, "week"));
  return listWeeklyReviews(db, session.actor, week, { teamId: searchParam(request, "team") });
});

export const POST = teamHandler(async ({ db, session, request }) =>
  submitWeeklyReview(db, session.actor, (await readJson(request)) as WeeklyReviewInput),
);
