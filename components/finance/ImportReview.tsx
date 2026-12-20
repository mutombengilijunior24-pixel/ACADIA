"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";

import { buttonClass, inputClass, Notice, Pill, Section } from "@/components/data/ui";
import {
  applyImport,
  CURRENCY_LABELS,
  formatAmount,
  importProblems,
  parseAmount,
  POSTE_BY_CODE,
  postesOf,
  runChecks,
  SECTION_LABELS,
  sortedExercises,
  statementsFound,
  UNIT_LABELS,
  type AmountUnit,
  type Currency,
  type FinanceDossier,
  type ImportChoices,
  type SectionId,
  type StatementProposal,
} from "@/lib/core/finance";

const SECTIONS: SectionId[] = ["actif", "passif", "cr", "tft"];

/** Relecture d'un import avant de remplir la grille : exercices, montants à confirmer, lignes non reconnues, montants lus. */
export function ImportReview({
  proposal,
  fileName,
  origin,
  dossier,
  fromScratch,
  onCancel,
  onApply,
}: {
  proposal: StatementProposal;
  fileName: string;
  origin: "import" | "ia";
  dossier: FinanceDossier;
  /** Les chiffres actuels sont ceux de la démonstration : ils ne sont pas conservés. */
  fromScratch: boolean;
  onCancel: () => void;
  onApply: (dossier: FinanceDossier) => void;
}) {
  const [years, setYears] = useState<Record<string, string>>(() => Object.fromEntries(proposal.columns.map((c) => [c.key, c.year ? String(c.year) : ""])));
  const [ignored, setIgnored] = useState<Record<string, boolean>>({});
  const [assignments, setAssignments] = useState<ImportChoices["assignments"]>({});
  const [confirmed, setConfirmed] = useState<ImportChoices["confirmed"]>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [unit, setUnit] = useState<AmountUnit | null>(proposal.unit);
  const [currency, setCurrency] = useState<Currency | null>(proposal.currency);

  const choices: ImportChoices = {
    years: Object.fromEntries(proposal.columns.map((c) => [c.key, ignored[c.key] ? null : /^\d{4}$/.test(years[c.key]) ? Number(years[c.key]) : undefined])),
    assignments,
    confirmed,
    unit,
    currency,
  };
  const problems = [...importProblems(proposal, choices), ...(unit === null ? ["Indiquez l'unité des montants."] : []), ...(currency === null ? ["Indiquez la monnaie des états."] : [])];
  const columns = proposal.columns.filter((c) => !ignored[c.key]);
  const titleOf = (key: string) => years[key] || proposal.columns.find((c) => c.key === key)?.title || key;
  const { found, absent } = statementsFound(proposal);
  const preview = problems.length ? null : applyImport(dossier, proposal, choices, origin, fromScratch);
  const balances = preview ? runChecks(preview).filter((c) => c.key.startsWith("equilibre:")) : [];
  const waiting = proposal.doubts.filter((d) => !ignored[d.column] && !(d.id in confirmed));
  const unassigned = proposal.unknown.filter((l) => !(l.id in assignments));

  const confirm = (id: string, fallback: number) => {
    const parsed = parseAmount(drafts[id] ?? formatAmount(fallback));
    if (parsed.ok) setConfirmed({ ...confirmed, [id]: parsed.value });
  };

  return (
    <div className="space-y-5">
      <Section
        title="Ce qu'ACADIA a lu"
        description={`« ${fileName} ». Rien n'est encore enregistré : vérifiez, puis reportez les montants dans votre grille.`}
        action={
          <button type="button" className={buttonClass.ghost} onClick={onCancel}>
            Choisir un autre fichier
          </button>
        }
      >
        <div className="space-y-4">
          <p className="flex flex-wrap gap-2">
            {found.map((s) => (
              <Pill key={s} tone="green">
                {s} : trouvé
              </Pill>
            ))}
            {absent.map((s) => (
              <Pill key={s}>{s} : absent</Pill>
            ))}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {proposal.columns.map((c) => (
              <div key={c.key} className={`rounded-xl p-3 ring-1 ${ignored[c.key] ? "bg-slate-50 ring-slate-200" : "bg-white ring-slate-200"}`}>
                <label className="block text-xs font-semibold text-slate-600">
                  Exercice (lu : « {c.title} »)
                  <input className={`${inputClass} mt-1`} inputMode="numeric" maxLength={4} placeholder="Année, ex. 2023" value={years[c.key]} disabled={ignored[c.key]} onChange={(e) => setYears({ ...years, [c.key]: e.target.value.trim() })} />
                </label>
                <label className="mt-2 flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" className="h-4 w-4" checked={!!ignored[c.key]} onChange={(e) => setIgnored({ ...ignored, [c.key]: e.target.checked })} /> Ne pas importer cet exercice
                </label>
              </div>
            ))}
            <label className="block rounded-xl p-3 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
              Unité des montants {proposal.unit === null ? "(non trouvée dans le fichier)" : ""}
              <select className={`${inputClass} mt-1`} value={unit ?? ""} onChange={(e) => setUnit(e.target.value ? (Number(e.target.value) as AmountUnit) : null)}>
                <option value="">Choisir…</option>
                {([1, 1000, 1_000_000] as AmountUnit[]).map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block rounded-xl p-3 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
              Monnaie {proposal.currency === null ? "(non trouvée dans le fichier)" : ""}
              <select className={`${inputClass} mt-1`} value={currency ?? ""} onChange={(e) => setCurrency(e.target.value ? (e.target.value as Currency) : null)}>
                <option value="">Choisir…</option>
                {(Object.keys(CURRENCY_LABELS) as Currency[]).map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {origin === "ia" ? (
            <Notice tone="warning" title="Lecture automatique : à comparer avec votre document">
              Un chiffre peut être mal lu. Les montants douteux sont listés ci-dessous, mais relisez aussi les autres, un par un.
            </Notice>
          ) : null}
          {proposal.notes.length ? (
            <Notice tone="info" title="À savoir">
              <ul className="list-disc space-y-1 pl-5">
                {proposal.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </div>
      </Section>

      {proposal.doubts.length ? (
        <Section title={`Montants à confirmer (${waiting.length} restant${waiting.length > 1 ? "s" : ""})`} description="Comparez avec votre document, corrigez si besoin, puis confirmez chaque montant.">
          <ul className="space-y-2">
            {proposal.doubts
              .filter((d) => !ignored[d.column])
              .map((d) => {
                const done = d.id in confirmed;
                const draft = drafts[d.id] ?? formatAmount(d.value);
                const valid = parseAmount(draft).ok;
                return (
                  <li key={d.id} className={`rounded-xl border p-3 text-sm ${done ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50"}`}>
                    <p className="font-semibold text-slate-900">
                      {POSTE_BY_CODE[d.code].label} ({d.code}), {titleOf(d.column)}
                    </p>
                    <p className="text-slate-700">{d.message}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        className={`${inputClass} w-44 text-right tabular-nums`}
                        inputMode="decimal"
                        aria-label={`Montant : ${POSTE_BY_CODE[d.code].label}, ${titleOf(d.column)}`}
                        aria-invalid={!valid || undefined}
                        value={draft}
                        onChange={(e) => {
                          setDrafts({ ...drafts, [d.id]: e.target.value });
                          const { [d.id]: _removed, ...rest } = confirmed;
                          void _removed;
                          setConfirmed(rest);
                        }}
                      />
                      {done ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                          <CheckCircle2 size={16} aria-hidden /> {confirmed[d.id] === null ? "Laissé vide" : "Confirmé"}
                        </span>
                      ) : (
                        <button type="button" className={buttonClass.secondary} disabled={!valid} onClick={() => confirm(d.id, d.value)}>
                          Confirmer ce montant
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
          </ul>
        </Section>
      ) : null}

      {proposal.unknown.length ? (
        <Section title={`Lignes non reconnues (${proposal.unknown.length})`} description="Choisissez le poste correspondant : le montant s'ajoute à ce poste. Sans choix, la ligne n'est pas reprise.">
          <ul className="divide-y divide-slate-100">
            {proposal.unknown.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{line.label}</p>
                  <p className="text-xs text-slate-600">
                    {line.where} · {columns.filter((c) => c.key in line.amounts).map((c) => `${titleOf(c.key)} : ${formatAmount(line.amounts[c.key])}`).join(" ; ")}
                  </p>
                  {line.suggestion && !(line.id in assignments) ? (
                    <button type="button" className={`${buttonClass.ghost} mt-1`} onClick={() => setAssignments({ ...assignments, [line.id]: line.suggestion })}>
                      Est-ce « {POSTE_BY_CODE[line.suggestion].label} » ? Oui
                    </button>
                  ) : null}
                </div>
                <select className={`${inputClass} w-full sm:w-80`} aria-label={`Poste pour « ${line.label} »`} value={assignments[line.id] ?? ""} onChange={(e) => setAssignments({ ...assignments, [line.id]: e.target.value || null })}>
                  <option value="">Ne pas reprendre cette ligne</option>
                  {SECTIONS.filter((s) => !line.section || s === line.section).map((s) => (
                    <optgroup key={s} label={SECTION_LABELS[s]}>
                      {postesOf(s).map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} — {p.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Montants reconnus" description="Vous pourrez encore tout corriger dans la grille à l'étape suivante.">
        <div className="space-y-3">
          {SECTIONS.map((s) => {
            const postes = postesOf(s).filter((p) => columns.some((c) => proposal.values[c.key][p.code]));
            if (!postes.length) return null;
            return (
              <details key={s} open={origin === "ia"} className="rounded-xl ring-1 ring-slate-200">
                <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-900">
                  {SECTION_LABELS[s]} <span className="font-normal text-slate-600">({postes.length} postes lus)</span>
                </summary>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          Poste
                        </th>
                        {columns.map((c) => (
                          <th key={c.key} scope="col" className="px-3 py-2 text-right font-semibold">
                            {titleOf(c.key)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {postes.map((p) => (
                        <tr key={p.code} className="border-t border-slate-100">
                          <th scope="row" className={`px-3 py-1.5 text-left ${p.kind === "total" ? "font-semibold text-slate-900" : "font-normal text-slate-700"}`}>
                            <span className="mr-1.5 font-mono text-xs text-slate-500">{p.code}</span>
                            {p.label}
                          </th>
                          {columns.map((c) => (
                            <td key={c.key} className="px-3 py-1.5 text-right tabular-nums text-slate-900" title={proposal.values[c.key][p.code]?.where}>
                              {formatAmount(proposal.values[c.key][p.code]?.value) || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </div>
      </Section>

      <Section title="Reporter dans ma grille">
        <div className="space-y-3 text-sm">
          {problems.length ? <p className="text-slate-700">À faire avant de continuer : {problems.join(" ")}</p> : null}
          {balances.length && preview ? (
            <p className="flex flex-wrap gap-2">
              {sortedExercises(preview.exercises).flatMap((e) => {
                const check = balances.find((b) => b.exerciseId === e.id);
                return check ? [<Pill key={e.id} tone={check.status === "ok" ? "green" : "red"}>{check.status === "ok" ? `${e.label} : actif = passif` : `${e.label} : écart actif − passif de ${formatAmount(check.gap)}`}</Pill>] : [];
              })}
            </p>
          ) : null}
          {unassigned.length ? <p className="text-slate-700">{unassigned.length} ligne(s) non reconnue(s) ne seront pas reprises.</p> : null}
          <button type="button" className={buttonClass.primary} disabled={!preview} onClick={() => preview && onApply(preview)}>
            <CheckCircle2 size={18} aria-hidden /> Reporter ces montants et les vérifier
          </button>
        </div>
      </Section>
    </div>
  );
}
