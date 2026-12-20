import { describe, expect, it } from "vitest";

import { DEFAULT_IMPORT_LIMITS } from "@/lib/core/data/limits";
import type { RawValue } from "@/lib/core/data/types";
import { readXlsx } from "@/lib/core/data/xlsx";
import { buildWorkbook } from "@/lib/core/export/xlsx";
import { applyImport, blockingGaps, buildProposal, demoDossier, emptyDossier, importProblems, matchLine, POSTES, readStatementSheets, resolveExercise, runChecks, statementsFound, type ImportChoices, type StatementProposal, type TableSheet } from "@/lib/core/finance";
import { statementTemplate } from "@/lib/core/finance/template";

const propose = (sheets: TableSheet[], fileName = "etats.xlsx"): StatementProposal => {
  const read = readStatementSheets(sheets, fileName);
  if (!read.ok) throw new Error(read.error);
  return buildProposal(read.source);
};
const accept = (p: StatementProposal, patch: Partial<ImportChoices> = {}): ImportChoices => ({
  years: Object.fromEntries(p.columns.map((c) => [c.key, c.year ?? undefined])),
  assignments: {},
  confirmed: Object.fromEntries(p.doubts.map((d) => [d.id, d.value])),
  unit: p.unit,
  currency: p.currency,
  ...patch,
});
const read = (p: StatementProposal, column: string) => Object.fromEntries(Object.entries(p.values[column]).map(([k, v]) => [k, v.value]));

/** Présentation officielle : brut, amortissements, net N et net N-1 sous des titres fusionnés ; actif et passif côte à côte. */
const OFFICIAL: RawValue[][] = [
  ["Désignation entité : ETS MAMBA & FILS", null, null, null, null, null, null, null, null, null, null, null],
  ["BILAN AU 31 DÉCEMBRE 2023 (en milliers de CDF)", null, null, null, null, null, null, null, null, null, null, null],
  ["REF", "ACTIF", "Note", "EXERCICE AU 31/12/N", null, null, "EXERCICE AU 31/12/N-1", "REF", "PASSIF", "Note", "EXERCICE AU 31/12/N", "EXERCICE AU 31/12/N-1"],
  [null, null, null, "BRUT", "AMORT. et DEPREC.", "NET", "NET", null, null, null, "NET", "NET"],
  ["AI", "IMMOBILISATIONS CORPORELLES", 3, 900, 300, 600, 500, "CA", "Capital", 13, 400, 400],
  ["AK", "Bâtiments", null, 900, 300, 600, 500, "CJ", "Résultat net de l'exercice", null, 150, 100],
  ["AZ", "TOTAL ACTIF IMMOBILISE", null, 900, 300, 600, 500, "CP", "TOTAL CAPITAUX PROPRES ET RESSOURCES ASSIMILEES", null, 550, 500],
  ["BB", "STOCKS ET ENCOURS", 6, 250, 50, 200, 150, "DJ", "Fournisseurs d'exploitation", 17, 350, 220],
  ["BS", "Banques, chèques postaux, caisse", 11, 100, 0, 100, 70, "DP", "TOTAL PASSIF CIRCULANT", null, 350, 220],
  ["BZ", "TOTAL GENERAL", null, 1250, 350, 900, 720, "DZ", "TOTAL GENERAL", null, 900, 720],
];

describe("import d'états financiers", () => {
  it("modèle officiel : montants nets, deux exercices, actif et passif côte à côte, unité, monnaie et entreprise", () => {
    const p = propose([{ name: "Bilan", rows: OFFICIAL }]);
    expect(p.columns.map((c) => [c.key, c.year])).toEqual([["2023", 2023], ["2022", 2022]]);
    expect(read(p, "2023")).toEqual({ AI: 600, AK: 600, AZ: 600, BB: 200, BS: 100, BZ: 900, CA: 400, CJ: 150, CP: 550, DJ: 350, DP: 350, DZ: 900 });
    expect(read(p, "2022")).toMatchObject({ AK: 500, BZ: 720, CJ: 100, DZ: 720 });
    expect(p).toMatchObject({ unit: 1000, currency: "CDF", company: "ETS MAMBA & FILS", unknown: [], doubts: [] });
    expect(statementsFound(p)).toEqual({ found: ["Bilan"], absent: ["Compte de résultat", "Tableau des flux de trésorerie"] });

    const dossier = applyImport(emptyDossier(), p, accept(p), "import", false);
    expect(dossier.exercises.map((e) => e.label).sort()).toEqual(["2022", "2023"]);
    expect(dossier.company).toMatchObject({ name: "ETS MAMBA & FILS", unit: 1000, currency: "CDF" });
    expect(dossier.origins["ex-2023"].BZ).toBe("import");
    expect(blockingGaps(runChecks(dossier))).toEqual([]);
  });

  it("tableau simple sans codes : libellés courants, lignes inconnues montrées, total ambigu résolu par la partie du bilan", () => {
    const p = propose([
      {
        name: "Feuil1",
        rows: [
          ["Libellé", 2021, 2022],
          ["ACTIF", null, null],
          ["Immobilisations corporelles", 500, 520],
          ["Stocks", "1 200", "1 350"],
          ["Créances clients", 300, 280],
          ["Caisse du magasin", 40, 55],
          ["Total actif", 2040, 2205],
          ["PASSIF", null, null],
          ["Capital social", 1000, 1000],
          ["Résultat de l'exercice", 240, 305],
          ["Dettes fournisseurs", 800, 900],
          ["Total passif", 2040, 2205],
        ],
      },
    ]);
    expect(read(p, "2022")).toEqual({ AI: 520, BB: 1350, BI: 280, BZ: 2205, CA: 1000, CJ: 305, DJ: 900, DZ: 2205 });
    expect(p.unknown.map((u) => [u.label, u.amounts])).toEqual([["Caisse du magasin", { "2021": 40, "2022": 55 }]]);
    // L'étudiant attribue la ligne : ses montants s'ajoutent au poste choisi.
    const d = applyImport(emptyDossier(), p, accept(p, { assignments: { [p.unknown[0].id]: "BS" } }), "import", false);
    expect(d.values["ex-2022"].BS).toBe(55);
  });

  it("charges écrites en négatif : signe retiré, variation de stocks inversée de la même façon", () => {
    const p = propose([
      {
        name: "Compte de résultat 2023",
        rows: [
          ["REF", "LIBELLES", "", "Note", "N"],
          ["TA", "Ventes de marchandises", "A", 21, 1000],
          ["RA", "Achats de marchandises", "-", 22, -600],
          ["RB", "Variation de stocks de marchandises", "-/+", 6, 50],
          ["XA", "MARGE COMMERCIALE (Somme TA à RB)", null, null, 450],
          ["RK", "Charges de personnel", "-", 27, -100],
          ["XI", "RESULTAT NET", null, null, 350],
        ],
      },
    ]);
    expect(read(p, "2023")).toEqual({ TA: 1000, RA: 600, RB: -50, XA: 450, RK: 100, XI: 350 });
    expect(p.notes.join(" ")).toContain("le signe a été retiré");
    const d = applyImport(emptyDossier(), p, accept(p), "import", false);
    expect(resolveExercise(d, "ex-2023").XI).toMatchObject({ value: 350, computed: 350 });
  });

  it("année inconnue : rien n'est supposé, l'étudiant l'indique ; deux colonnes ne portent pas la même année", () => {
    const rows = OFFICIAL.slice(2);
    const p = propose([{ name: "Bilan", rows }]);
    expect(p.columns.map((c) => [c.key, c.year])).toEqual([["N-0", null], ["N-1", null]]);
    expect(importProblems(p, accept(p))).toEqual(["Indiquez l'année de chaque exercice."]);
    expect(importProblems(p, accept(p, { years: { "N-0": 2023, "N-1": 2023 } }))).toEqual(["Deux colonnes portent la même année."]);
    expect(importProblems(p, accept(p, { years: { "N-0": 2023, "N-1": null } }))).toEqual([]);
    expect(applyImport(emptyDossier(), p, accept(p, { years: { "N-0": 2023, "N-1": null } }), "import", false).exercises.map((e) => e.label)).toEqual(["2023"]);
  });

  it("montant contradictoire : signalé et à confirmer, jamais choisi en silence", () => {
    const p = propose([
      { name: "Bilan 2023", rows: OFFICIAL },
      { name: "Bilan 2022", rows: [["REF", "ACTIF", "31/12/2022"], ["AK", "Bâtiments", 480], ["BB", "Stocks et encours", 150], ["BS", "Banques, chèques postaux, caisse", 70]] },
    ]);
    expect(p.doubts).toHaveLength(1);
    expect(p.doubts[0]).toMatchObject({ column: "2022", code: "AK", value: 500 });
    expect(importProblems(p, accept(p, { confirmed: {} }))).toEqual(["1 montant(s) à confirmer."]);
    const d = applyImport(emptyDossier(), p, accept(p, { confirmed: { [p.doubts[0].id]: 480 } }), "import", false);
    expect(d.values["ex-2022"].AK).toBe(480);
  });

  it("codes de l'ancien SYSCOHADA : le libellé prime, un code incohérent n'est pas cru", () => {
    expect(matchLine("Clients", "BI", "actif")).toEqual({ code: "BI", suggestion: null });
    // « AQ » désigne aujourd'hui les immobilisations financières.
    expect(matchLine("Logiciels", "AQ", "actif")).toMatchObject({ code: "AF", codeMismatch: true });
    expect(matchLine("Charges constatées d'avance", null, "actif").code).toBeNull();
    // Sans savoir de quel état il s'agit, « résultat net » peut être au bilan ou au compte de résultat.
    expect(matchLine("Résultat net de l'exercice", null, null).code).toBeNull();
    expect(matchLine("Total général", null, "passif").code).toBe("DZ");
  });

  it("chaque libellé officiel est reconnu dans son état, sans erreur d'attribution", () => {
    for (const poste of POSTES) expect([poste.code, matchLine(poste.label, null, poste.section).code]).toEqual([poste.code, poste.code]);
  });

  it("état resté à zéro et fichier sans état : rien n'est inventé", () => {
    const zero = propose([
      { name: "Bilan 2023", rows: OFFICIAL },
      { name: "TFT", rows: [["REF", "LIBELLES", "2023"], ["ZA", "Trésorerie nette au 1er janvier", 0], ["FA", "Capacité d'autofinancement globale (CAFG)", 0], ["ZB", "Flux de trésorerie provenant des activités opérationnelles", 0]] },
    ]);
    expect(statementsFound(zero).absent).toContain("Tableau des flux de trésorerie");
    const none = readStatementSheets([{ name: "Enquête", rows: [["Sexe", "Âge"], ["F", 22], ["M", 25]] }], "enquete.xlsx");
    expect(none.ok).toBe(false);
  });

  it("modèle ACADIA : vide, il n'apporte rien ; rempli, il redonne exactement les mêmes états", async () => {
    const empty = await readXlsx(statementTemplate(2023), DEFAULT_IMPORT_LIMITS);
    if (!empty.ok) throw new Error(empty.issue.message);
    expect(empty.sheets.map((s) => s.name)).toHaveLength(5);
    expect(readStatementSheets(empty.sheets, "modele.xlsx").ok).toBe(false);

    const demo = demoDossier();
    const years = demo.exercises.map((e) => e.id);
    const filled = empty.sheets.map((sheet) => ({
      ...sheet,
      rows: sheet.rows.map((row) => (typeof row[0] === "string" && /^[A-Z]{2}$/.test(row[0]) ? [row[0], row[1], row[2], ...years.map((id) => demo.values[id]?.[row[0] as string] ?? null)] : row)) as RawValue[][],
    }));
    const p = propose(filled, "modele.xlsx");
    expect(p).toMatchObject({ unit: 1, currency: "CDF", unknown: [], doubts: [], notes: [] });
    const d = applyImport(demo, p, accept(p), "import", true);
    expect(d.exercises.map((e) => e.label).sort()).toEqual(demo.exercises.map((e) => e.label).sort());
    for (const e of d.exercises) expect(d.values[e.id]).toEqual(demo.values[demo.exercises.find((x) => x.label === e.label)!.id]);
    expect(d.company.name).toBe("");
  });

  it("vrai fichier Excel : lecture identique après écriture sur disque", async () => {
    const bytes = buildWorkbook([{ name: "Bilan", rows: OFFICIAL.map((r) => r.map((v) => (v !== null && typeof v === "object" ? v.iso : v))) }]);
    const book = await readXlsx(bytes, DEFAULT_IMPORT_LIMITS);
    if (!book.ok) throw new Error(book.issue.message);
    expect(read(propose(book.sheets), "2023").BZ).toBe(900);
  });
});
