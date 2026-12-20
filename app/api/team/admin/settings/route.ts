import { readJson, teamHandler } from "@/lib/team/http";
import { updateOrgSettings } from "@/lib/team/services/admin";
import type { OrgSettingsInput } from "@/lib/team/validation";

export const PATCH = teamHandler(async ({ db, session, request }) =>
  updateOrgSettings(db, session.actor, (await readJson(request)) as OrgSettingsInput),
);
