import { readJson, teamHandler } from "@/lib/team/http";
import { addEvidence } from "@/lib/team/services/tasks";
import type { AddEvidenceInput } from "@/lib/team/validation";

export const POST = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  addEvidence(db, session.actor, params.id, (await readJson(request)) as AddEvidenceInput),
);
