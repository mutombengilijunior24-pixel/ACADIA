import { teamHandler } from "@/lib/team/http";
import { validateEvidence } from "@/lib/team/services/tasks";

export const POST = teamHandler<{ id: string }>(async ({ db, session, params }) =>
  validateEvidence(db, session.actor, params.id),
);
