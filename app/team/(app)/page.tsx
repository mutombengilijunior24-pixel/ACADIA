import { redirect } from "next/navigation";

import { requireSession } from "@/lib/team/auth";
import { canAccessCeoDashboard } from "@/lib/team/rbac";

export default async function TeamHome() {
  const { actor } = await requireSession();
  redirect(canAccessCeoDashboard(actor) ? "/team/dashboard" : "/team/today");
}
