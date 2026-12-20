import { teamHandler } from "@/lib/team/http";
import { getCeoDashboard } from "@/lib/team/services/dashboard";

export const GET = teamHandler(async ({ db, session }) => getCeoDashboard(db, session.actor, session.org));
