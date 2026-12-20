import { teamHandler } from "@/lib/team/http";
import { getMemberProfile } from "@/lib/team/services/members";

export const GET = teamHandler<{ id: string }>(async ({ db, session, params }) =>
  getMemberProfile(db, session.actor, params.id, session.org),
);
