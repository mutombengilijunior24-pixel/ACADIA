import { DailyReportForm, MonthlyReviewForm, WeeklyReviewForm, type ReviewLineValue } from "@/components/team/ReportForms";
import { bandTone, KPI_CATEGORY_LABELS, ROLE_LABELS } from "@/components/team/labels";
import { Empty, PageHeader, Panel, Pill, Tabs } from "@/components/team/ui";
import { TeamRole } from "@/lib/generated/team/enums";
import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { requireSession } from "@/lib/team/auth";
import { addDays, formatDayKeyFr, isoWeekKey, monthKey as toMonthKey, weekKeyRange, formatShortDateFr } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { canSeeTeamPage, isCeo, reviewScopeKey } from "@/lib/team/rbac";
import {
  dailyReportTrend,
  getOwnDailyReport,
  listDailyReports,
  listMonthlyReviews,
  listWeeklyReviews,
  monthlyMetrics,
  weeklyDraftLines,
  type ReportFilter,
} from "@/lib/team/services/reports";
import { dayKeySchema, monthKeySchema, weekKeySchema } from "@/lib/team/validation";

export const metadata = { title: "Rapports — ACADIA Team OS" };

type Query = { tab?: string; date?: string; week?: string; month?: string; team?: string; role?: string; member?: string };

const asRecord = (value: unknown): Record<string, number | string | null> =>
  value && typeof value === "object" ? (value as Record<string, number | string | null>) : {};

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const query = await searchParams;
  const tab = query.tab === "weekly" || query.tab === "monthly" ? query.tab : "daily";
  const viewer = canSeeTeamPage(actor);

  const teams = viewer
    ? await db.team.findMany({
        where: isCeo(actor) || actor.role === "HR" ? {} : { id: { in: actor.leadTeamIds } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];

  const filter: ReportFilter = {
    teamId: teams.some((team) => team.id === query.team) ? query.team : undefined,
    role: query.role && query.role in TeamRole ? (query.role as TeamRole) : undefined,
    memberId: query.member,
  };

  const base = (next: Partial<Query>) => {
    const params = new URLSearchParams();
    const merged = { ...query, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    return `/team/reports?${params.toString()}`;
  };

  const filters = viewer ? (
    <div className="mb-4 flex flex-wrap gap-2">
      <Tabs
        active={filter.teamId ?? "all"}
        items={[{ key: "all", label: "Toutes les équipes", href: base({ team: undefined }) }, ...teams.map((team) => ({ key: team.id, label: team.name, href: base({ team: team.id }) }))]}
      />
      <Tabs
        active={filter.role ?? "all"}
        items={[{ key: "all", label: "Tous les rôles", href: base({ role: undefined }) }, ...Object.keys(TeamRole).map((role) => ({ key: role, label: ROLE_LABELS[role], href: base({ role }) }))]}
      />
    </div>
  ) : null;

  return (
    <>
      <PageHeader title="Rapports" subtitle="Daily, weekly, monthly — prévu, réalisé, écarts, apprentissages." />
      <Tabs
        active={tab}
        items={[
          { key: "daily", label: "Daily", href: "/team/reports?tab=daily" },
          { key: "weekly", label: "Weekly", href: "/team/reports?tab=weekly" },
          { key: "monthly", label: "Monthly", href: "/team/reports?tab=monthly" },
        ]}
      />
      {tab === "daily" ? await Daily() : tab === "weekly" ? await Weekly() : await Monthly()}
    </>
  );

  async function Daily() {
    const date = dayKeySchema.catch(org.today).parse(query.date ?? org.today);
    const ownDate = date === org.today || date === addDays(org.today, -1) ? date : org.today;
    const [own, list, trend] = await Promise.all([
      getOwnDailyReport(db, actor, ownDate),
      viewer ? listDailyReports(db, actor, date, filter) : Promise.resolve(null),
      viewer ? dailyReportTrend(db, actor, org.today, 7, filter) : Promise.resolve([]),
    ]);

    return (
      <div className="space-y-6">
        <Panel title={`Mon daily report — ${formatDayKeyFr(ownDate)}`}>
          <DailyReportForm
            key={ownDate}
            date={ownDate}
            initial={
              own
                ? {
                    yesterdayResult: own.yesterdayResult,
                    todayPriority: own.todayPriority,
                    activities: asRecord(own.activities),
                    results: asRecord(own.results),
                    blocker: own.blocker,
                    tomorrowPriority: own.tomorrowPriority,
                  }
                : null
            }
          />
        </Panel>

        {list ? (
          <>
            {filters}
            <Tabs
              active={date}
              items={Array.from({ length: 5 }, (_, index) => addDays(org.today, -index)).map((day) => ({
                key: day,
                label: day === org.today ? "Aujourd'hui" : formatShortDateFr(day),
                href: base({ date: day }),
              }))}
            />
            <Panel title="Tendance (7 jours)">
              <div className="grid grid-cols-7 gap-1 text-center text-xs">
                {trend.map((day) => (
                  <div key={day.day} className="rounded-lg bg-slate-50 p-1.5">
                    <p className="text-slate-500">{formatShortDateFr(day.day)}</p>
                    <p className="font-bold text-slate-900">
                      {day.submitted}/{day.expected}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
            <div className="grid gap-4 lg:grid-cols-3">
              <Panel title={`Manquants (${list.missing.length})`}>
                {list.missing.length === 0 ? <Empty>Tout le monde a soumis.</Empty> : null}
                <ul className="space-y-1 text-sm">
                  {list.missing.map((member) => (
                    <li key={member.id}>
                      {member.name} <span className="text-slate-500">· {ROLE_LABELS[member.role]}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title={`Soumis (${list.submitted.length})`} className="lg:col-span-2">
                {list.submitted.length === 0 ? <Empty>Aucun rapport pour ce jour.</Empty> : null}
                <ul className="space-y-3">
                  {list.submitted.map((report) => {
                    const results = asRecord(report.results);
                    return (
                      <li key={report.id} className="rounded-xl bg-slate-50 p-3 text-sm">
                        <p className="font-semibold text-slate-900">
                          {report.member.name} <span className="font-normal text-slate-500">· {ROLE_LABELS[report.member.role]}</span>
                        </p>
                        {report.todayPriority ? <p>Priorité : {report.todayPriority}</p> : null}
                        {report.yesterdayResult ? <p>Résultat d&apos;hier : {report.yesterdayResult}</p> : null}
                        <p className="text-slate-600">
                          Leads {results.leads ?? 0} · RDV {results.meetings ?? 0} · Paiements {results.payments ?? 0} · Outputs {results.outputs ?? 0}
                        </p>
                        {report.blocker ? <p className="text-red-700">Blocage : {report.blocker}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </div>
          </>
        ) : null}
      </div>
    );
  }

  async function Weekly() {
    const weekKey = weekKeySchema.catch(isoWeekKey(org.today)).parse(query.week ?? isoWeekKey(org.today));
    const range = weekKeyRange(weekKey);
    const [draft, overview] = await Promise.all([weeklyDraftLines(db, actor.id, weekKey), listWeeklyReviews(db, actor, weekKey, filter)]);
    const mine = overview.reviews.find((review) => review.scopeKey === reviewScopeKey({ kind: "member", memberId: actor.id }));
    const company = overview.reviews.find((review) => review.scopeKey === "company");
    const lines = (value: unknown): ReviewLineValue[] => (Array.isArray(value) ? (value as ReviewLineValue[]) : []);
    const previousWeek = isoWeekKey(addDays(range.start, -7));

    return (
      <div className="space-y-6">
        <Tabs
          active={weekKey}
          items={[
            { key: previousWeek, label: `Semaine ${previousWeek.slice(-2)}`, href: base({ week: previousWeek }) },
            { key: isoWeekKey(org.today), label: "Cette semaine", href: base({ week: isoWeekKey(org.today) }) },
          ]}
        />
        <Panel title={`Ma revue — ${formatShortDateFr(range.start)} → ${formatShortDateFr(range.end)}`}>
          <WeeklyReviewForm
            key={weekKey}
            weekKey={weekKey}
            scope={{ kind: "member" }}
            initialLines={mine ? lines(mine.lines) : draft}
            initial={mine ? { wins: mine.wins, blockers: mine.blockers, learning: mine.learning, nextWeek: mine.nextWeek } : null}
          />
        </Panel>
        {isCeo(actor) ? (
          <Panel title="Revue entreprise">
            <WeeklyReviewForm
              key={`company-${weekKey}`}
              weekKey={weekKey}
              scope={{ kind: "company" }}
              initialLines={company ? lines(company.lines) : []}
              initial={company ? { wins: company.wins, blockers: company.blockers, learning: company.learning, nextWeek: company.nextWeek } : null}
            />
          </Panel>
        ) : null}
        {viewer ? filters : null}
        <Panel title={`Revues soumises (${overview.reviews.length})${viewer ? ` · manquantes : ${overview.missing.length}` : ""}`}>
          {overview.reviews.length === 0 ? <Empty>Aucune revue pour cette semaine.</Empty> : null}
          <ul className="space-y-4">
            {overview.reviews.map((review) => (
              <li key={review.id} className="rounded-xl bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-900">
                  {review.scope.kind === "company" ? "Entreprise" : review.scope.kind === "team" ? "Équipe" : review.authorName}
                </p>
                {lines(review.lines).length > 0 ? (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-left text-xs">
                      <thead className="text-slate-500">
                        <tr>
                          <th className="py-1 pr-2 font-medium">Indicateur</th>
                          <th className="py-1 pr-2 text-right font-medium">Cible</th>
                          <th className="py-1 pr-2 text-right font-medium">Réalisé</th>
                          <th className="py-1 pr-2 text-right font-medium">Écart</th>
                          <th className="py-1 font-medium">Commentaire / action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines(review.lines).map((line, index) => (
                          <tr key={index} className="border-t border-slate-200">
                            <td className="py-1 pr-2">{line.label}</td>
                            <td className="py-1 pr-2 text-right tabular-nums">{line.target}</td>
                            <td className="py-1 pr-2 text-right tabular-nums">{line.actual}</td>
                            <td className={`py-1 pr-2 text-right font-semibold tabular-nums ${line.actual - line.target < 0 ? "text-red-600" : "text-emerald-700"}`}>
                              {line.actual - line.target}
                            </td>
                            <td className="py-1">{[line.comment, line.nextAction].filter(Boolean).join(" → ") || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {review.wins ? <p className="mt-2">🏆 {review.wins}</p> : null}
                {review.blockers ? <p className="text-red-700">Blocages : {review.blockers}</p> : null}
                {review.learning ? <p>Apprentissage : {review.learning}</p> : null}
                {review.nextWeek ? <p>Semaine prochaine : {review.nextWeek}</p> : null}
              </li>
            ))}
          </ul>
          {viewer && overview.missing.length > 0 ? (
            <p className="mt-3 text-sm text-slate-500">Manquantes : {overview.missing.map((member) => member.name).join(", ")}</p>
          ) : null}
        </Panel>
      </div>
    );
  }

  async function Monthly() {
    const monthKey = monthKeySchema.catch(toMonthKey(org.today)).parse(query.month ?? toMonthKey(org.today));
    await refreshAcadiaKpis(db, org);
    const [metrics, reviews] = await Promise.all([monthlyMetrics(db, actor, monthKey, org), listMonthlyReviews(db, actor, monthKey)]);
    const ownScope = isCeo(actor) ? ({ kind: "company" } as const) : ({ kind: "member" } as const);
    const ownKey = isCeo(actor) ? "company" : reviewScopeKey({ kind: "member", memberId: actor.id });
    const own = reviews.find((review) => review.scopeKey === ownKey);
    const categories = [...new Set(metrics.kpis.map((kpi) => kpi.category))];

    return (
      <div className="space-y-6">
        <Panel title={`Indicateurs — ${monthKey}`}>
          <div className="mb-4 grid grid-cols-3 gap-2">
            {(["execution", "output", "outcome"] as const).map((key) => (
              <div key={key} className="rounded-xl bg-slate-50 p-3 text-center">
                <p className="text-xs uppercase text-slate-500">{key}</p>
                <p className="text-xl font-bold">{formatPercent(metrics.team[key].rate)}</p>
                <Pill tone={bandTone(metrics.team[key].band)}>{metrics.team[key].band === "NONE" ? "—" : metrics.team[key].band}</Pill>
              </div>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => (
              <div key={category}>
                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{KPI_CATEGORY_LABELS[category]}</p>
                <ul className="text-sm">
                  {metrics.kpis
                    .filter((kpi) => kpi.category === category)
                    .map((kpi) => (
                      <li key={kpi.key} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                        <span className="truncate text-slate-600">{kpi.name}</span>
                        <span className="font-semibold tabular-nums">{formatNumber(kpi.value, kpi.unit)}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title={isCeo(actor) ? "Revue mensuelle entreprise" : "Ma revue mensuelle"}>
          <MonthlyReviewForm
            key={monthKey}
            monthKey={monthKey}
            scope={ownScope}
            initial={own ? { whatWorked: own.whatWorked, whatFailed: own.whatFailed, learned: own.learned, changesNext: own.changesNext } : null}
          />
        </Panel>
        <Panel title="Revues du mois">
          {reviews.length === 0 ? <Empty>Aucune revue pour ce mois.</Empty> : null}
          <ul className="space-y-3 text-sm">
            {reviews.map((review) => (
              <li key={review.id} className="rounded-xl bg-slate-50 p-3">
                <p className="font-semibold">{review.scope.kind === "company" ? "Entreprise" : review.authorName}</p>
                <p>
                  <strong>Ce qui a marché :</strong> {review.whatWorked}
                </p>
                <p>
                  <strong>Ce qui a échoué :</strong> {review.whatFailed}
                </p>
                <p>
                  <strong>Appris :</strong> {review.learned}
                </p>
                <p>
                  <strong>Ce qui change :</strong> {review.changesNext}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    );
  }
}
