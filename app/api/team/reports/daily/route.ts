import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { listDailyReports, submitDailyReport } from "@/lib/team/services/reports";
import { dayKeySchema, type DailyReportInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) => {
  const date = dayKeySchema.catch(session.org.today).parse(searchParam(request, "date"));
  return listDailyReports(db, session.actor, date, {
    teamId: searchParam(request, "team"),
    memberId: searchParam(request, "member"),
  });
});

export const POST = teamHandler(async ({ db, session, request }) =>
  submitDailyReport(db, session.actor, (await readJson(request)) as DailyReportInput, session.org),
);
