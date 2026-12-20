import Link from "next/link";

import NewTaskForm from "@/components/team/NewTaskForm";
import NotificationsList from "@/components/team/NotificationsList";
import TaskItem from "@/components/team/TaskItem";
import { healthTone } from "@/components/team/labels";
import { toTaskDTO } from "@/components/team/serialize";
import { Empty, PageHeader, Panel, ProgressBar } from "@/components/team/ui";
import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { requireSession } from "@/lib/team/auth";
import { formatAge, formatDayKeyFr, isoWeekday } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { formatNumber, formatPercent } from "@/lib/team/formulas";
import { listGoals } from "@/lib/team/services/goals";
import { companyTotals } from "@/lib/team/services/kpis";
import { listAssignableMembers, listDirectory } from "@/lib/team/services/members";
import { listMissions } from "@/lib/team/services/missions";
import { getOwnDailyReport } from "@/lib/team/services/reports";
import { generateTasksForMember, listNotifications, listTodayTasks } from "@/lib/team/services/tasks";

export const metadata = { title: "Aujourd'hui — ACADIA Team OS" };

export default async function TodayPage() {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const now = new Date();

  // Génération idempotente des tâches du jour/semaine/mois (aucun doublon possible).
  await Promise.all([generateTasksForMember(db, actor.id, org), refreshAcadiaKpis(db, org)]);

  const [tasks, goals, notifications, report, assignees, directory, missions] = await Promise.all([
    listTodayTasks(db, actor.id, org),
    listGoals(db, actor, org, { activeOnly: true }),
    listNotifications(db, actor),
    getOwnDailyReport(db, actor, org.today),
    listAssignableMembers(db, actor),
    listDirectory(db),
    listMissions(db, actor, "mine", org),
  ]);

  const companyGoals = goals.filter((goal) => goal.scope === "COMPANY").slice(0, 8);
  const todayValues = await companyTotals(
    db,
    companyGoals.map((goal) => goal.metricKey).filter((key): key is string => !!key),
    { start: org.today, end: org.today },
  );

  const dtos = tasks.map((task) => toTaskDTO(task, now, org.timezone));
  const required = dtos.filter((task) => task.required && task.status !== "CANCELLED");
  const done = required.filter((task) => task.status === "COMPLETED").length;
  const counters = dtos.filter((task) => task.kind === "COUNTER" && task.recurrence === "DAILY");
  const checklist = dtos.filter((task) => task.kind === "CHECK" && task.recurrence === "DAILY");
  const periodic = dtos.filter((task) => task.recurrence === "WEEKLY" || task.recurrence === "MONTHLY");
  const adHoc = dtos.filter((task) => task.recurrence === "ONCE");
  const people = directory.filter((person) => person.id !== actor.id).map(({ id, name }) => ({ id, name }));

  const list = (items: typeof dtos) => (
    <ul className="space-y-3">
      {items.map((task) => (
        <TaskItem key={task.id} task={task} people={people} />
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader
        title="ACADIA Today"
        subtitle={<span className="capitalize">{formatDayKeyFr(org.today)}</span>}
        action={
          <NewTaskForm
            selfId={actor.id}
            assignees={assignees}
            goals={goals.map(({ id, title }) => ({ id, title }))}
            missions={missions.map(({ id, title }) => ({ id, title }))}
          />
        }
      />

      <NotificationsList
        items={notifications.map((notification) => ({
          id: notification.id,
          title: notification.title,
          link: notification.link,
          age: formatAge(notification.createdAt, now),
        }))}
      />

      {isoWeekday(org.today) === org.weeklyReviewDay ? (
        <Link
          href="/team/reports?tab=weekly"
          className="mb-5 flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700"
        >
          C&apos;est le jour de la revue hebdomadaire : cible, réalisé, écarts, apprentissages.
          <span aria-hidden>→</span>
        </Link>
      ) : null}

      {companyGoals.length > 0 ? (
        <Panel title="Objectifs d'entreprise" className="mb-5">
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
            {companyGoals.map((goal) => {
              const today = goal.metricKey ? todayValues.get(goal.metricKey) : null;
              return (
                <div key={goal.id} className="min-w-0 rounded-xl bg-slate-50 p-3">
                  <p className="truncate text-xs font-medium text-slate-500" title={goal.title}>
                    {goal.title}
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {formatNumber(goal.value, goal.unit)}
                    <span className="text-sm font-normal text-slate-400"> / {formatNumber(goal.target, goal.unit)}</span>
                  </p>
                  <ProgressBar value={goal.progress} tone={healthTone(goal.health)} label={goal.title} />
                  <p className="mt-1 text-xs text-slate-500">
                    {formatPercent(goal.progress)}
                    {today ? ` · +${formatNumber(today, goal.unit)} aujourd'hui` : ""}
                  </p>
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Ma journée</p>
          <p className="text-sm text-slate-500">
            {done} / {required.length} tâches requises terminées
          </p>
        </div>
        <div className="w-full sm:w-48">
          <ProgressBar value={required.length ? (done / required.length) * 100 : null} tone="green" label="Avancement de la journée" />
        </div>
        {!report ? (
          <Link href="/team/reports?tab=daily" className="text-sm font-semibold text-blue-600 hover:underline">
            Remplir mon daily report →
          </Link>
        ) : (
          <span className="text-sm text-emerald-700">Daily report envoyé ✓</span>
        )}
      </div>

      {dtos.length === 0 ? (
        <Empty>Aucune tâche pour aujourd&apos;hui. Les templates de votre rôle se configurent dans l&apos;administration.</Empty>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        {counters.length > 0 ? (
          <section aria-labelledby="counters">
            <h2 id="counters" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Compteurs du jour
            </h2>
            {list(counters)}
          </section>
        ) : null}
        {checklist.length > 0 ? (
          <section aria-labelledby="checklist">
            <h2 id="checklist" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Checklist du jour
            </h2>
            {list(checklist)}
          </section>
        ) : null}
        {adHoc.length > 0 ? (
          <section aria-labelledby="adhoc">
            <h2 id="adhoc" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Tâches assignées
            </h2>
            {list(adHoc)}
          </section>
        ) : null}
        {periodic.length > 0 ? (
          <section aria-labelledby="periodic">
            <h2 id="periodic" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Cette semaine / ce mois
            </h2>
            {list(periodic)}
          </section>
        ) : null}
      </div>
    </>
  );
}
