import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ROLE_LABELS } from "@/components/team/labels";
import TeamNav, { type NavKey } from "@/components/team/TeamNav";
import { requireSession } from "@/lib/team/auth";
import { getDb } from "@/lib/team/db";
import { canAccessCeoDashboard, canConfigure, canManagePeople, canSeeTeamPage } from "@/lib/team/rbac";

export const metadata: Metadata = {
  title: "ACADIA Team OS",
  description: "Le cockpit d'exécution de l'équipe ACADIA.",
};

export default async function TeamLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const { actor } = session;

  const allowed: NavKey[] = ["today", "goals", "missions", "kpis", "blockers", "reports"];
  if (canAccessCeoDashboard(actor)) allowed.unshift("dashboard");
  if (canSeeTeamPage(actor)) allowed.push("members");
  if (canConfigure(actor) || canManagePeople(actor)) allowed.push("admin");

  const unread = await getDb().notification.count({ where: { recipientId: actor.id, readAt: null } });

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <TeamNav
        allowed={allowed}
        member={{ name: session.member.name, roleLabel: ROLE_LABELS[session.member.role] ?? session.member.role }}
        unread={unread}
      />
      <main className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-10 lg:pt-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
