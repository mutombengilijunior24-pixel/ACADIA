import { readJson, teamHandler } from "@/lib/team/http";
import { upsertKpiDefinition } from "@/lib/team/services/kpis";
import type { KpiDefinitionInput } from "@/lib/team/validation";

export const POST = teamHandler(async ({ db, session, request }) =>
  upsertKpiDefinition(db, session.actor, (await readJson(request)) as KpiDefinitionInput),
);
