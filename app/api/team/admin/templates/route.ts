import { readJson, teamHandler } from "@/lib/team/http";
import { createTaskTemplate } from "@/lib/team/services/admin";
import type { TaskTemplateInput } from "@/lib/team/validation";

export const POST = teamHandler(async ({ db, session, request }) =>
  createTaskTemplate(db, session.actor, (await readJson(request)) as TaskTemplateInput),
);
