import { readJson, teamHandler } from "@/lib/team/http";
import { applyTaskAction, getTask } from "@/lib/team/services/tasks";
import type { TaskActionInput } from "@/lib/team/validation";

export const GET = teamHandler<{ id: string }>(async ({ db, session, params }) => getTask(db, session.actor, params.id));

/** PATCH : { action: increment | setProgress | complete | start | reopen | cancel | result, … } */
export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  applyTaskAction(db, session.actor, params.id, (await readJson(request)) as TaskActionInput, session.org),
);
