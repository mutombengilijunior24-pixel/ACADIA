import Link from "next/link";
import { redirect } from "next/navigation";

import GenerateAllButton from "@/components/team/GenerateAllButton";
import { BLOCKER_PRIORITY_LABELS, priorityTone, type Tone } from "@/components/team/labels";
import Scorecard from "@/components/team/Scorecard";
import { Empty, PageHeader, Panel, Pill, ProgressBar, Stat } from "@/components/team/ui";
import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { requireSession } from "@/lib/team/auth";
import { formatAge, formatDayKeyFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { canAccessCeoDashboard } from "@/lib/team/rbac";
import { getCeoDashboard, type TopItem } from "@/lib/team/services/dashboard";

export const metadata = { title: "Dashboard CEO — ACADIA Team OS" };

const DOT: Record<"red" | "orange" | "green", string> = { red: "bg-red-500", orange: "bg-orange-500", green: "bg-emerald-500" };

function TopList({ title, items, empty, href }: { title: string; items: TopItem[]; empty: string; href: string }) {
  return (
    <Panel
      title={title}
      action={
        <Link href={href} className="text-sm font-medium text-blue-600 hover:underline">
          Voir tout
        </Link>
      }
    >
      {items.length === 0 ? <Empty>{empty}</Empty> : null}
      <ol className="space-y-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link href={item.href} className="flex items-start gap-3 rounded-xl p-2 hover:bg-slate-50">
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[item.tone]}`} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-900">{item.title}</span>
                <span className="block truncate text-xs text-slate-500">{item.detail}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export default async function DashboardPage() {
  const session = await requireSession();
  if (!canAccessCeoDashboard(session.actor)) redirect("/team/today");
  await refreshAcadiaKpis(getDb(), session.org);
  const data = await getCeoDashboard(getDb(), session.actor, session.org);
  const now = new Date();

  const metricRow = (items: typeof data.marketing) => (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => (
        <Stat
          key={item.key}
          label={item.label}
          value={formatNumber(item.month, item.unit)}
          tone={item.lowerIsBetter && (item.month ?? 0) > 0 ? "red" : undefined}
        />
      ))}
    </div>
  );

  return (
    <>
      <PageHeader title="ACADIA CEO Dashboard" subtitle={<span className="capitalize">{formatDayKeyFr(data.today)}</span>} action={<GenerateAllButton />} />

      <Panel title="Attention today" className="mb-5">
        {data.attention.length === 0 ? <Empty>Rien à signaler pour le moment.</Empty> : null}
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.attention.map((item) => (
            <li key={item.label}>
              <Link href={item.href} className="flex min-h-11 items-center gap-3 rounded-xl bg-slate-50 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[item.tone]}`} aria-hidden />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="mb-5 grid gap-4 md:grid-cols-3">
        {data.headline.map((item) => (
          <Panel key={item.key} title={item.label}>
            <p className="text-3xl font-bold tabular-nums text-slate-900">{formatNumber(item.total, item.unit)}</p>
            <p className="mb-2 text-sm text-slate-500">
              cumul{item.target !== null ? ` · objectif ${formatNumber(item.target, item.unit)}` : " · aucun objectif configuré"}
            </p>
            {item.target !== null ? <ProgressBar value={item.progress} label={`${item.label} vs objectif`} /> : null}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat label="Aujourd'hui" value={formatNumber(item.today, item.unit)} />
              <Stat label="Semaine" value={formatNumber(item.week, item.unit)} />
              <Stat
                label="Mois"
                value={formatNumber(item.month, item.unit)}
                hint={item.monthTarget !== null ? `${formatPercent(item.monthProgress)} de ${formatNumber(item.monthTarget, item.unit)}` : undefined}
              />
            </div>
          </Panel>
        ))}
      </div>

      <div className="mb-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <TopList title="Top 3 priorités" items={data.priorities} empty="Aucune priorité critique." href="/team/missions?filter=AT_RISK" />
        <Panel
          title="Top 3 blocages"
          action={
            <Link href="/team/blockers" className="text-sm font-medium text-blue-600 hover:underline">
              Voir tout
            </Link>
          }
        >
          {data.blockers.length === 0 ? <Empty>Aucun blocage ouvert.</Empty> : null}
          <ol className="space-y-2">
            {data.blockers.map((blocker) => (
              <li key={blocker.id} className="rounded-xl p-2 text-sm">
                <div className="flex items-center gap-2">
                  <Pill tone={priorityTone(blocker.priority) as Tone}>{BLOCKER_PRIORITY_LABELS[blocker.priority]}</Pill>
                  <span className="text-xs text-slate-500">{formatAge(blocker.createdAt, now)}</span>
                </div>
                <p className="mt-1 truncate font-medium text-slate-900">{blocker.title}</p>
                <p className="truncate text-xs text-slate-500">
                  {blocker.reporter.name} → {blocker.responsible?.name ?? "à désigner"}
                </p>
              </li>
            ))}
          </ol>
        </Panel>
        <TopList title="Top 3 risques" items={data.risks} empty="Aucun objectif sous le rythme." href="/team/goals" />
        <TopList title="Top 3 wins" items={data.wins} empty="Pas encore de win cette semaine." href="/team/reports?tab=weekly" />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Marketing (mois)">{metricRow(data.marketing)}</Panel>
        <Panel title="Partenariats (mois)">{metricRow(data.partnerships)}</Panel>
        <Panel title="Produit (mois)">{metricRow(data.product)}</Panel>
        <Panel title="Équipe (semaine)">
          <Scorecard score={data.team.score} compact />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Stat label="Tâches bloquées" value={data.team.blockedTasks} tone={data.team.blockedTasks > 0 ? "red" : undefined} />
            <Stat label="En retard" value={data.team.overdueTasks} tone={data.team.overdueTasks > 0 ? "red" : undefined} />
          </div>
        </Panel>
      </div>
    </>
  );
}
