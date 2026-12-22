import { redirect } from "next/navigation";

import { KpiDefinitionForm, MemberRow, NewMemberForm, NewTeamForm, NewTemplateForm, SettingsForm, TemplateRow } from "@/components/team/AdminForms";
import { KPI_CATEGORY_LABELS, ROLE_LABELS } from "@/components/team/labels";
import SeedGoalsButton from "@/components/team/SeedGoalsButton";
import { PageHeader, Panel, Pill, Tabs } from "@/components/team/ui";
import { TeamRole } from "@/lib/generated/team/enums";
import { requireSession } from "@/lib/team/auth";
import { getOrgSettings } from "@/lib/team/context";
import { getDb } from "@/lib/team/db";
import { acadiaAccountsByEmail } from "@/lib/server/team/acadiaAccounts";
import { acadiaAccess } from "@/lib/team/identity";
import { canAssignRole, canConfigure, canManagePeople } from "@/lib/team/rbac";
import { listTaskTemplates } from "@/lib/team/services/admin";
import { listKpiDefinitions } from "@/lib/team/services/kpis";
import { listAllMembers, listTeams } from "@/lib/team/services/members";

export const metadata = { title: "Administration — ACADIA Team OS" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await requireSession();
  const { actor } = session;
  const configure = canConfigure(actor);
  const people = canManagePeople(actor);
  if (!configure && !people) redirect("/team/today");

  const tabs = [
    ...(configure ? [{ key: "templates", label: "Templates de tâches" }, { key: "kpis", label: "KPI" }] : []),
    { key: "people", label: "Membres & équipes" },
    ...(configure ? [{ key: "settings", label: "Réglages" }] : []),
  ];
  const requested = (await searchParams).tab;
  const tab = tabs.find((item) => item.key === requested)?.key ?? tabs[0].key;
  const db = getDb();

  return (
    <>
      <PageHeader title="Administration" subtitle="Toute la configuration se modifie ici, sans toucher au code." />
      <Tabs active={tab} items={tabs.map((item) => ({ ...item, href: `/team/admin?tab=${item.key}` }))} />
      {tab === "templates" ? await Templates() : tab === "kpis" ? await Kpis() : tab === "settings" ? await Settings() : await People()}
    </>
  );

  async function Templates() {
    const [templates, kpis] = await Promise.all([listTaskTemplates(db), listKpiDefinitions(db)]);
    const kpiOptions = kpis.map(({ key, name }) => ({ key, name }));
    const roles = [...new Set(templates.map((template) => template.role))];
    return (
      <div className="space-y-6">
        <Panel title="Ajouter un template">
          <NewTemplateForm kpis={kpiOptions} />
        </Panel>
        <p className="text-sm text-slate-500">
          Une modification s&apos;applique aux prochaines périodes générées ; les tâches déjà créées gardent leur cible (historique fidèle).
        </p>
        {roles.map((role) => (
          <Panel key={role} title={ROLE_LABELS[role]}>
            <ul className="space-y-2">
              {templates
                .filter((template) => template.role === role)
                .map((template) => (
                  <TemplateRow key={template.id} template={template} kpis={kpiOptions} />
                ))}
            </ul>
          </Panel>
        ))}
      </div>
    );
  }

  async function Kpis() {
    const kpis = await listKpiDefinitions(db, { includeDisabled: true });
    return (
      <div className="space-y-6">
        <Panel title="Ajouter / modifier un KPI (même clé = mise à jour)">
          <KpiDefinitionForm />
        </Panel>
        <Panel title="KPI définis">
          <ul className="divide-y divide-slate-100 text-sm">
            {kpis.map((kpi) => (
              <li key={kpi.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{kpi.name}</span> <code className="text-xs text-slate-500">{kpi.key}</code>
                </span>
                <span className="flex flex-wrap gap-1">
                  <Pill>{KPI_CATEGORY_LABELS[kpi.category]}</Pill>
                  <Pill>{kpi.aggregation === "SUM" ? "Somme" : "Dernière valeur"}</Pill>
                  {kpi.unit ? <Pill>{kpi.unit}</Pill> : null}
                  {kpi.lowerIsBetter ? <Pill tone="yellow">↓ mieux</Pill> : null}
                  {!kpi.enabled ? <Pill tone="red">Désactivé</Pill> : null}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    );
  }

  async function People() {
    const [members, teams] = await Promise.all([listAllMembers(db, actor), listTeams(db)]);
    // Qui peut entrer avec son compte ACADIA (même adresse, même mot de passe) : voir acadiaAccess.
    const accounts = await acadiaAccountsByEmail(members.map((member) => member.email)).catch(() => null);
    const acadiaStatus = (member: (typeof members)[number]) => {
      if (!accounts) return "unknown" as const;
      const account = accounts.get(member.email);
      if (!account) return "none" as const;
      // Un membre désactivé garde son statut affiché : la ligne est déjà grisée.
      const access = acadiaAccess({ ...member, active: true }, account);
      return access === "needs_approval" ? access : ("ok" as const);
    };
    const assignable = Object.keys(TeamRole).filter((role) => canAssignRole(actor, role as TeamRole, null));
    const teamOptions = teams.map(({ id, name }) => ({ id, name }));
    return (
      <div className="space-y-6">
        <Panel title="Ajouter un membre">
          <p className="mb-3 text-sm text-slate-500">
            Mettez l&apos;adresse de son compte ACADIA : la personne entre ensuite sur /team avec « Entrer avec mon compte ACADIA », avec
            son mot de passe ACADIA habituel. Sans compte ACADIA, son accès se crée dans Supabase (Authentication → Users → Add user).
          </p>
          <NewMemberForm teams={teamOptions} roles={assignable} />
        </Panel>
        <Panel title="Équipes">
          <NewTeamForm />
          <p className="mt-3 text-sm text-slate-600">{teams.length ? teams.map((team) => `${team.name} (${team.members.length})`).join(" · ") : "Aucune équipe."}</p>
        </Panel>
        <Panel title={`Membres (${members.length})`}>
          <ul className="space-y-2">
            {members.map((member) => (
              <MemberRow
                key={member.id}
                member={{
                  id: member.id,
                  name: member.name,
                  email: member.email,
                  role: member.role,
                  active: member.active,
                  acadia: acadiaStatus(member),
                  teamAccount: !!member.authUserId && !member.authUserId.startsWith("acadia:"),
                  teams: member.memberships.map((membership) => ({ id: membership.team.id, name: membership.team.name, isLead: membership.isLead })),
                }}
                roles={assignable}
                teams={teamOptions}
                editable={actor.role === "CEO" || member.role !== "CEO"}
              />
            ))}
          </ul>
        </Panel>
      </div>
    );
  }

  async function Settings() {
    const settings = await getOrgSettings(db);
    return (
      <div className="space-y-6">
        <Panel title="Organisation">
          <SettingsForm timezone={settings.timezone} weeklyReviewDay={settings.weeklyReviewDay} />
        </Panel>
        <Panel title="Objectifs 2026–2027">
          <p className="mb-3 text-sm text-slate-500">
            Ajoute les objectifs fixés par la direction (10 000 utilisateurs, 1 000 payants, 20 000 $…) et les cibles par université. Ceux qui
            existent déjà ne sont ni modifiés ni doublés.
          </p>
          <SeedGoalsButton />
        </Panel>
      </div>
    );
  }
}
