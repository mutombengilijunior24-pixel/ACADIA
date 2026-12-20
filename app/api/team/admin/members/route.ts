import { readJson, teamHandler } from "@/lib/team/http";
import { createMember, listAllMembers } from "@/lib/team/services/members";
import type { CreateMemberInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session }) => listAllMembers(db, session.actor));

export const POST = teamHandler(async ({ db, session, request }) =>
  createMember(db, session.actor, (await readJson(request)) as CreateMemberInput),
);
