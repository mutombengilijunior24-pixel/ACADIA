import Link from "next/link";

import { CreateGoalForm, GoalQuickUpdate } from "@/components/team/GoalForms";
import {
  GOAL_PERIOD_LABELS,
  GOAL_SCOPE_LABELS,
  HEALTH_LABELS,
  MISSION_STATUS_LABELS,
  healthTone,
} from "@/components/team/labels";
import { Empty, PageHeader, Pill, ProgressBar, Tabs } from "@/components/team/ui";
import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { requireSession } from "@/lib/team/auth";
import { managedMemberIds } from "@/lib/team/context";
import { dateToDayKey, formatShortDateFr, monthRange } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { isCeo, leadsTeam } from "@/lib/team/rbac";
import { listGoals, type GoalView } from "@/lib/team/services/goals";
import { listKpiDefinitions } from "@/lib/team/services/kpis";
import { listAssignableMembers, listTeams } from "@/lib/team/services/members";

export const metadata = { title: "Objectifs — ACADIA Team OS" };

const PERIOD_ORDER = ["DAY", "WEEK", "MONTH", "QUARTER", "YEAR"] as const;

export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const view = (await searchParams).view === "all" ? "all" : "active";
  await refreshAcadiaKpis(db, org);

  const [goals, kpis, teams, assignable, managed] = await Promise.all([
    listGoals(db, actor, org, { activeOnly: view === "active" }),
    listKpiDefinitions(db),
    listTeams(db),
    listAssignableMembers(db, actor),
    managedMemberIds(db, actor),
  ]);

  const canWrite = (goal: GoalView) => {
    if (isCeo(actor)) return true;
    if (goal.scope === "TEAM") return leadsTeam(actor, goal.teamId);
    if (goal.scope === "INDIVIDUAL") return goal.ownerId === actor.id || (!!goal.ownerId && managed.includes(goal.ownerId));
    return false;
  };

  const scopes = isCeo(actor)
    ? ["COMPANY", "CAMPAIGN", "TEAM", "ROLE", "INDIVIDUAL", "MISSION"]
    : actor.leadTeamIds.length > 0
      ? ["TEAM", "INDIVIDUAL"]
      : ["INDIVIDUAL"];
  const month = monthRange(org.today);

  return (
    <>
      <PageHeader title="Mes objectifs" subtitle="Annuel → trimestriel → mensuel → hebdomadaire → quotidien" />

      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <Tabs
          active={view}
          items={[
            { key: "active", label: "En cours", href: "/team/goals" },
            { key: "all", label: "Tous", href: "/team/goals?view=all" },
          ]}
        />
      </div>

      <CreateGoalForm
        scopes={scopes}
        teams={teams
          .filter((team) => isCeo(actor) || actor.leadTeamIds.includes(team.id))
          .map((team) => ({ id: team.id, name: team.name }))}
        members={assignable.map((member) => ({ id: member.id, name: member.id === actor.id ? "Moi" : member.name }))}
        kpis={kpis.map((kpi) => ({ key: kpi.key, name: kpi.name }))}
        parents={goals.map((goal) => ({ id: goal.id, title: goal.title }))}
        defaultStart={month.start}
        defaultEnd={month.end}
      />

      {goals.length === 0 ? <Empty>Aucun objectif pour le moment.</Empty> : null}

      <div className="mt-2 space-y-8">
        {PERIOD_ORDER.map((period) => {
          const items = goals.filter((goal) => goal.period === period);
          if (items.length === 0) return null;
          return (
            <section key={period} aria-labelledby={`period-${period}`}>
              <h2 id={`period-${period}`} className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
                Objectifs — {GOAL_PERIOD_LABELS[period]}
              </h2>
              <ul className="grid gap-3 md:grid-cols-2">
                {items.map((goal) => (
                  <li key={goal.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Pill tone="blue">{GOAL_SCOPE_LABELS[goal.scope]}</Pill>
                      {goal.segment ? <Pill>{goal.segment}</Pill> : null}
                      <Pill tone={healthTone(goal.health)}>{HEALTH_LABELS[goal.health]}</Pill>
                      {goal.status === "COMPLETED" || goal.status === "CANCELLED" ? (
                        <Pill>{goal.status === "COMPLETED" ? "Clôturé" : "Annulé"}</Pill>
                      ) : null}
                    </div>
                    <p className="mt-2 font-semibold text-slate-900">{goal.title}</p>
                    {goal.description ? <p className="text-sm text-slate-500">{goal.description}</p> : null}
                    <div className="mt-3 flex items-baseline justify-between gap-2">
                      <p className="text-lg font-bold text-slate-900">
                        {formatNumber(goal.value, goal.unit)}
                        <span className="text-sm font-normal text-slate-400">
                          {" "}
                          / {goal.direction === "AT_MOST" ? "max " : ""}
                          {formatNumber(goal.target, goal.unit)}
                        </span>
                      </p>
                      <p className="text-sm font-semibold text-slate-700">{formatPercent(goal.progress)}</p>
                    </div>
                    <ProgressBar value={goal.progress} tone={healthTone(goal.health)} label={goal.title} />
                    <p className="mt-2 text-xs text-slate-500">
                      {formatShortDateFr(goal.startDate)} → {formatShortDateFr(goal.endDate)} {dateToDayKey(goal.endDate).slice(0, 4)}
                      {goal.owner ? ` · ${goal.owner.name}` : ""}
                      {goal.team ? ` · ${goal.team.name}` : ""}
                      {goal.measured ? " · mesuré via KPI" : " · saisie manuelle"}
                    </p>
                    {goal.missions.length > 0 ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Missions :{" "}
                        {goal.missions.map((mission, index) => (
                          <span key={mission.id}>
                            {index > 0 ? ", " : ""}
                            <Link href={`/team/missions/${mission.id}`} className="text-blue-600 hover:underline">
                              {mission.title}
                            </Link>{" "}
                            ({MISSION_STATUS_LABELS[mission.status]})
                          </span>
                        ))}
                      </p>
                    ) : null}
                    {canWrite(goal) ? (
                      <GoalQuickUpdate goalId={goal.id} measured={goal.measured} current={goal.current} status={goal.status} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
