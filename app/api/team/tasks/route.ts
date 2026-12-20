import { readJson, teamHandler } from "@/lib/team/http";
import { createTask, listTodayTasks } from "@/lib/team/services/tasks";
import type { CreateTaskInput } from "@/lib/team/validation";

/** GET : tâches « Aujourd'hui » de la personne connectée. */
export const GET = teamHandler(async ({ db, session }) => ({
  today: session.org.today,
  tasks: await listTodayTasks(db, session.actor.id, session.org),
}));

/** POST : créer une tâche (pour soi, ou pour un membre piloté). */
export const POST = teamHandler(async ({ db, session, request }) =>
  createTask(db, session.actor, (await readJson(request)) as CreateTaskInput, session.org),
);
