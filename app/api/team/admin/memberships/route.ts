import { readJson, teamHandler } from "@/lib/team/http";
import { setMembership } from "@/lib/team/services/members";
import type { MembershipInput } from "@/lib/team/validation";

export const POST = teamHandler(async ({ db, session, request }) =>
  setMembership(db, session.actor, (await readJson(request)) as MembershipInput),
);
