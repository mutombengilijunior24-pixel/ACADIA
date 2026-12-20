import { TeamRole } from "@/lib/generated/team/enums";
import { periodRange, type PeriodUnit } from "@/lib/team/dates";
import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { kpiSummary, recordKpiValue, type MeasureDimension } from "@/lib/team/services/kpis";
import type { RecordKpiInput } from "@/lib/team/validation";

const PERIODS: PeriodUnit[] = ["DAY", "WEEK", "MONTH", "QUARTER", "YEAR"];

/** GET ?period=MONTH&scope=company|team|individual|campaign|role&id=… */
export const GET = teamHandler(async ({ db, session, request }) => {
  const periodParam = searchParam(request, "period") as PeriodUnit | undefined;
  const period = periodParam && PERIODS.includes(periodParam) ? periodParam : "MONTH";
  const id = searchParam(request, "id");
  const scope = searchParam(request, "scope");

  let dimension: MeasureDimension = { kind: "COMPANY" };
  if (scope === "team" && id) dimension = { kind: "TEAM", teamId: id };
  if (scope === "individual") dimension = { kind: "INDIVIDUAL", memberId: id ?? session.actor.id };
  if (scope === "campaign" && id) dimension = { kind: "CAMPAIGN", segment: id };
  if (scope === "role" && id && id in TeamRole) dimension = { kind: "ROLE", role: id as TeamRole };

  return kpiSummary(db, session.actor, { range: periodRange(period, session.org.today), dimension });
});

/** POST : saisie d'une valeur KPI. */
export const POST = teamHandler(async ({ db, session, request }) =>
  recordKpiValue(db, session.actor, (await readJson(request)) as RecordKpiInput),
);
