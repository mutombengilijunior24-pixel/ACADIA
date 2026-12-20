import { teamHandler } from "@/lib/team/http";
import { deleteKpiValue } from "@/lib/team/services/kpis";

export const DELETE = teamHandler<{ id: string }>(async ({ db, session, params }) => {
  await deleteKpiValue(db, session.actor, params.id);
  return { ok: true };
});
