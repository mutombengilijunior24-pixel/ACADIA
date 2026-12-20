import { readJson, searchParam, teamHandler } from "@/lib/team/http";
import { createBlocker, listBlockers } from "@/lib/team/services/blockers";
import { blockerFilterSchema, type CreateBlockerInput } from "@/lib/team/validation";

export const GET = teamHandler(async ({ db, session, request }) => {
  const filter = blockerFilterSchema.parse({
    status: searchParam(request, "status"),
    priority: searchParam(request, "priority"),
  });
  return listBlockers(db, session.actor, filter);
});

export const POST = teamHandler(async ({ db, session, request }) =>
  createBlocker(db, session.actor, (await readJson(request)) as CreateBlockerInput, session.org),
);
