import { monthKey } from "@/lib/team/dates";
import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { listMonthlyReviews, submitMonthlyReview } from "@/lib/team/services/reports";
import { monthKeySchema, type MonthlyReviewInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) => {
  const month = monthKeySchema.catch(monthKey(session.org.today)).parse(searchParam(request, "month"));
  return listMonthlyReviews(db, session.actor, month);
});

export const POST = teamHandler(async ({ db, session, request }) =>
  submitMonthlyReview(db, session.actor, (await readJson(request)) as MonthlyReviewInput, session.org),
);
