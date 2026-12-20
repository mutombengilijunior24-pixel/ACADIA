import { readJson, teamHandler } from "@/lib/team/http";
import { markNotificationsRead } from "@/lib/team/services/tasks";

export const POST = teamHandler(async ({ db, session, request }) => {
  const body = (await readJson(request).catch(() => ({}))) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id): id is string => typeof id === "string").slice(0, 100)
    : undefined;
  await markNotificationsRead(db, session.actor, ids);
  return { ok: true };
});
