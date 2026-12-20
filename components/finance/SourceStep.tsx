"use client";

import { useState } from "react";
import { Building2, FileUp, PencilLine } from "lucide-react";

import { buttonClass, Notice, Section } from "@/components/data/ui";
import type { FinanceDossier } from "@/lib/core/finance";

import { ImportStatements } from "./ImportStatements";

export type FinanceSource = "demo" | "manual" | "file";

/** Étape « Source des états » : comment l'étudiant fournit ses états financiers. */
export function SourceStep({ source, dossier, isDemo, onChoose, onImport }: { source: FinanceSource | null; dossier: FinanceDossier; isDemo: boolean; onChoose: (source: Exclude<FinanceSource, "file">) => void; onImport: (dossier: FinanceDossier) => void }) {
  const hasValues = Object.values(dossier.values).some((v) => Object.keys(v).length > 0);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const [importing, setImporting] = useState(false);
  const card = "flex h-full flex-col gap-2 rounded-2xl p-4 text-left text-sm ring-1 transition";
  return (
    <div className="space-y-5">
    <Section title="2. Mes états financiers" description="Le bilan, le compte de résultat et, si vous l'avez, le tableau des flux de trésorerie, pour un ou plusieurs exercices. Vous vérifierez chaque chiffre à l'étape suivante.">
      <div className="grid gap-3 md:grid-cols-3">
        <button type="button" className={`${card} ${source === "manual" ? "bg-emerald-50 ring-2 ring-emerald-400" : "bg-white ring-slate-200 hover:ring-slate-300"}`} onClick={() => onChoose("manual")}>
          <PencilLine size={22} className="text-emerald-600" aria-hidden />
          <span className="font-semibold text-slate-900">Saisir mes chiffres</span>
          <span className="text-slate-600">Une grille au format SYSCOHADA révisé : bilan, compte de résultat, flux de trésorerie. Les totaux sont calculés et contrôlés au fil de la saisie.</span>
        </button>
        <button type="button" aria-expanded={importing} className={`${card} ${importing || source === "file" ? "bg-emerald-50 ring-2 ring-emerald-400" : "bg-white ring-slate-200 hover:ring-slate-300"}`} onClick={() => setImporting(true)}>
          <FileUp size={22} className="text-emerald-600" aria-hidden />
          <span className="font-semibold text-slate-900">Importer un fichier</span>
          <span className="text-slate-600">Excel, PDF ou photos de vos états. ACADIA reconnaît les postes, vous vérifiez chaque montant dans la même grille.</span>
        </button>
        <button
          type="button"
          className={`${card} ${source === "demo" ? "bg-emerald-50 ring-2 ring-emerald-400" : "bg-white ring-slate-200 hover:ring-slate-300"}`}
          onClick={() => {
            if (hasValues && source !== "demo") setConfirmDemo(true);
            else onChoose("demo");
          }}
        >
          <Building2 size={22} className="text-emerald-600" aria-hidden />
          <span className="font-semibold text-slate-900">Entreprise fictive de démonstration</span>
          <span className="text-slate-600">« SOKAMA SARL », commerce de gros imaginaire, trois exercices (2021–2023). Pour découvrir le moteur : ces chiffres ne sont pas réels.</span>
        </button>
      </div>
      {confirmDemo ? (
        <div className="mt-4">
          <Notice
            tone="warning"
            title="Remplacer vos chiffres par la démonstration ?"
            action={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => {
                    setConfirmDemo(false);
                    onChoose("demo");
                  }}
                >
                  Remplacer
                </button>
                <button type="button" className={buttonClass.ghost} onClick={() => setConfirmDemo(false)}>
                  Annuler
                </button>
              </div>
            }
          >
            Les montants déjà saisis seront remplacés par ceux de l&apos;entreprise fictive.
          </Notice>
        </div>
      ) : null}
    </Section>
    {importing ? <ImportStatements dossier={dossier} fromScratch={isDemo} onApply={onImport} /> : null}
    </div>
  );
}
