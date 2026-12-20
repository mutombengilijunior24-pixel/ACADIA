import { notFound } from "next/navigation";

import { DeleteKpiValueButton, KpiEntryForm } from "@/components/team/KpiForms";
import { KPI_CATEGORY_LABELS, ROLE_LABELS } from "@/components/team/labels";
import { Empty, PageHeader, Panel, Tabs } from "@/components/team/ui";
import RefreshKpisButton from "@/components/team/RefreshKpisButton";
import { TeamRole } from "@/lib/generated/team/enums";
import { refreshAcadiaKpis } from "@/lib/server/team/refresh";
import { lastSyncedDay, linkedKpiKeys } from "@/lib/team/acadia";
import { requireSession } from "@/lib/team/auth";
import { managedMemberIds } from "@/lib/team/context";
import { dateToDayKey, formatShortDateFr, periodRange, type PeriodUnit } from "@/lib/team/dates";
import { getDb } from "@/lib/team/db";
import { TeamError } from "@/lib/team/errors";
import { formatNumber } from "@/lib/team/formulas";
import { canRecordKpi, isCeo } from "@/lib/team/rbac";
import { kpiSummary, listKpiDefinitions, listRecentKpiEntries, type MeasureDimension } from "@/lib/team/services/kpis";

export const metadata = { title: "KPI — ACADIA Team OS" };

const PERIODS: { key: PeriodUnit; label: string }[] = [
  { key: "DAY", label: "Aujourd'hui" },
  { key: "WEEK", label: "Semaine" },
  { key: "MONTH", label: "Mois" },
  { key: "QUARTER", label: "Trimestre" },
  { key: "YEAR", label: "Année" },
];

const SCOPES = [
  { key: "company", label: "Entreprise" },
  { key: "team", label: "Équipe" },
  { key: "role", label: "Rôle" },
  { key: "individual", label: "Individuel" },
  { key: "campaign", label: "Campagne" },
];

export default async function KpiPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; period?: string; id?: string }>;
}) {
  const session = await requireSession();
  const { actor, org } = session;
  const db = getDb();
  const query = await searchParams;

  const period = (PERIODS.find((item) => item.key === query.period)?.key ?? "MONTH") as PeriodUnit;
  const scope = SCOPES.find((item) => item.key === query.scope)?.key ?? "company";
  await refreshAcadiaKpis(db, org);

  const [teams, managed, segmentRows, definitions, linked, syncedOn] = await Promise.all([
    db.team.findMany({
      where: isCeo(actor) || actor.role === "HR" ? {} : { id: { in: actor.teamIds } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    managedMemberIds(db, actor),
    db.goal.findMany({ where: { segment: { not: null } }, select: { segment: true }, distinct: ["segment"] }),
    listKpiDefinitions(db),
    linkedKpiKeys(db),
    lastSyncedDay(db),
  ]);
  const segments = segmentRows.map((row) => row.segment as string);
  const people =
    isCeo(actor) || actor.role === "HR"
      ? await db.member.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : await db.member.findMany({ where: { id: { in: [actor.id, ...managed] } }, select: { id: true, name: true }, orderBy: { name: "asc" } });

  // Choix de la dimension et de ses options.
  let options: { id: string; label: string }[] = [];
  let dimension: MeasureDimension = { kind: "COMPANY" };
  let selected = query.id;
  if (scope === "team") {
    options = teams.map((team) => ({ id: team.id, label: team.name }));
    selected = selected ?? options[0]?.id;
    if (selected) dimension = { kind: "TEAM", teamId: selected };
  } else if (scope === "role") {
    options = Object.keys(TeamRole).map((role) => ({ id: role, label: ROLE_LABELS[role] }));
    selected = selected && selected in TeamRole ? selected : actor.role;
    dimension = { kind: "ROLE", role: selected as TeamRole };
  } else if (scope === "individual") {
    options = people.map((person) => ({ id: person.id, label: person.id === actor.id ? "Moi" : person.name }));
    selected = selected ?? actor.id;
    dimension = { kind: "INDIVIDUAL", memberId: selected };
  } else if (scope === "campaign") {
    options = segments.map((segment) => ({ id: segment, label: segment }));
    selected = selected ?? options[0]?.id;
    if (selected) dimension = { kind: "CAMPAIGN", segment: selected };
  }

  const range = periodRange(period, org.today);
  const hasDimension = scope === "company" || dimension.kind !== "COMPANY";
  const rows = hasDimension
    ? await kpiSummary(db, actor, { range, dimension }).catch((error: unknown) => {
        if (error instanceof TeamError && error.code === "NOT_FOUND") notFound();
        throw error;
      })
    : [];

  const recordable = definitions.filter((kpi) => canRecordKpi(actor, kpi.category) && !linked.has(kpi.key));
  const recent = recordable.length > 0 ? await listRecentKpiEntries(db, actor, 15) : [];
  // Saisies faites avant la liaison : elles s'ajoutent aux chiffres réels tant que le CEO ne les retire pas.
  const doubled = isCeo(actor) && linked.size > 0
    ? await db.kpiValue.findMany({ where: { source: "MANUAL", kpiKey: { in: [...linked] } }, orderBy: { date: "desc" }, take: 50, include: { kpi: { select: { name: true, unit: true } } } })
    : [];
  const href = (next: { scope?: string; period?: string; id?: string }) => {
    const params = new URLSearchParams({ scope: next.scope ?? scope, period: next.period ?? period });
    const id = "id" in next ? next.id : selected;
    if (id && (next.scope ?? scope) !== "company") params.set("id", id);
    return `/team/kpis?${params.toString()}`;
  };

  const categories = [...new Set(rows.map((row) => row.category))];

  return (
    <>
      <PageHeader title="KPI" subtitle={`Du ${formatShortDateFr(range.start)} au ${formatShortDateFr(range.end)} ${range.end.slice(0, 4)}`} action={linked.size > 0 ? <RefreshKpisButton /> : undefined} />
      {linked.size > 0 ? (
        <p className="mb-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
          Les KPI marqués « auto » viennent directement de la plateforme ACADIA : inscriptions, paiements confirmés, questionnaires publiés.
          {syncedOn ? ` Dernier relevé : ${syncedOn === org.today ? "aujourd'hui" : formatShortDateFr(syncedOn)}.` : ""}
        </p>
      ) : null}
      {doubled.length > 0 ? (
        <Panel title="Anciennes saisies à retirer" className="mb-4">
          <p className="mb-2 text-sm text-slate-600">Ces valeurs saisies à la main s&apos;ajoutent aux chiffres réels. Supprimez-les pour ne pas compter deux fois.</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {doubled.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">
                  {formatShortDateFr(dateToDayKey(entry.date))} · {entry.kpi.name}
                </span>
                <span className="flex items-center gap-1 font-semibold tabular-nums">
                  {formatNumber(entry.value, entry.kpi.unit)}
                  <DeleteKpiValueButton valueId={entry.id} />
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Tabs active={scope} items={SCOPES.map((item) => ({ key: item.key, label: item.label, href: href({ scope: item.key, id: undefined }) }))} />
      <Tabs active={period} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: href({ period: item.key }) }))} />
      {options.length > 0 ? (
        <Tabs active={selected ?? ""} items={options.map((option) => ({ key: option.id, label: option.label, href: href({ id: option.id }) }))} />
      ) : null}

      {!hasDimension ? <Empty>Aucune donnée disponible pour cette vue.</Empty> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {categories.map((category) => (
          <Panel key={category} title={KPI_CATEGORY_LABELS[category]}>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {rows
                  .filter((row) => row.category === category)
                  .map((row) => (
                    <tr key={row.key}>
                      <th scope="row" className="py-2 pr-3 text-left font-normal text-slate-700">
                        {row.name}
                        {linked.has(row.key) ? <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">auto</span> : null}
                      </th>
                      <td className="py-2 text-right font-semibold tabular-nums text-slate-900">{formatNumber(row.value, row.unit)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Panel>
        ))}
      </div>

      {recordable.length > 0 ? (
        <Panel title="Saisir une valeur" className="mt-6">
          <p className="mb-3 text-sm text-slate-500">
            Une saisie = la valeur d&apos;un jour (ex. inscriptions du jour). Les compteurs de tâches alimentent déjà leurs KPI
            automatiquement : ne les ressaisissez pas.
          </p>
          <KpiEntryForm
            kpis={recordable.map((kpi) => ({ key: kpi.key, name: kpi.name, unit: kpi.unit }))}
            today={org.today}
            segments={segments}
          />
          {recent.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {recent.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 truncate">
                    {formatShortDateFr(dateToDayKey(entry.date))} · {entry.kpi.name}
                    {entry.segment ? ` · ${entry.segment}` : ""}
                  </span>
                  <span className="flex items-center gap-1 font-semibold tabular-nums">
                    {formatNumber(entry.value, entry.kpi.unit)}
                    {isCeo(actor) ? <DeleteKpiValueButton valueId={entry.id} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
