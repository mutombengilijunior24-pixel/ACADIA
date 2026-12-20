import { readJson, teamHandler } from "@/lib/team/http";
import { updateTaskTemplate } from "@/lib/team/services/admin";
import type { TaskTemplateInput } from "@/lib/team/validation";

export const PATCH = teamHandler<{ id: string }>(async ({ db, session, params, request }) =>
  updateTaskTemplate(db, session.actor, params.id, (await readJson(request)) as Partial<TaskTemplateInput>),
);
