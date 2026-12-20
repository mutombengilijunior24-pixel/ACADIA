import { readJson, teamHandler } from "@/lib/team/http";
import { updateMember } from "@/lib/team/services/members";
import type { UpdateMemberInput } from "@/lib/team/validation";

export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  updateMember(db, session.actor, params.id, (await readJson(request)) as UpdateMemberInput),
);
