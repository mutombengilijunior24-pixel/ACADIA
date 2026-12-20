/**
 * Modèle Excel à remplir (SYSCOHADA révisé) : une feuille par état, un poste par ligne, une colonne par exercice.
 * L'import le relit sans aucune ambiguïté ; les totaux laissés vides sont calculés par ACADIA.
 */
import { buildWorkbook, type Cell, type Sheet } from "@/lib/core/export/xlsx";

import { postesOf, SECTION_LABELS, type Poste, type SectionId } from "./syscohada/chart";

const SENS = (p: Poste) => (p.kind === "total" ? "= total" : p.signed ? "+ ou −" : p.sign === -1 ? "sans signe" : "");

export function statementTemplate(lastYear: number, exercises = 3): Uint8Array {
  const years = Array.from({ length: exercises }, (_, i) => lastYear - exercises + 1 + i);
  const info: Sheet = {
    name: "Informations",
    titles: [0],
    rows: [
      ["Mes états financiers (SYSCOHADA révisé)"],
      [],
      ["Entreprise :", ""],
      ["Montants exprimés en", "unités"],
      ["Monnaie des états", "CDF"],
      [],
      ["Comment remplir ce fichier"],
      ["1. Écrivez le nom de l'entreprise et la monnaie ci-dessus. Pour l'unité, remplacez la valeur proposée si vos états sont arrondis."],
      ["2. Dans chaque feuille, changez les années en tête de colonne si nécessaire, puis recopiez les montants de vos états."],
      ["3. Écrivez les charges et les décaissements sans signe : ACADIA applique le sens lui-même."],
      ["4. Laissez vide ce qui ne figure pas dans vos états. Un total laissé vide est calculé par ACADIA ; un total rempli est vérifié."],
      ["5. Si vous n'avez pas de tableau des flux de trésorerie, laissez la feuille vide."],
    ],
    widths: [70, 30],
    bold: [6],
  };
  const sheets = (["actif", "passif", "cr", "tft"] as SectionId[]).map((section): Sheet => ({
    name: SECTION_LABELS[section],
    titles: [0],
    bold: [2],
    rows: [[`${SECTION_LABELS[section]}${section === "actif" ? " (montants nets)" : ""}`], [], ["Code", "Poste", "Sens", ...years], ...postesOf(section).map((p): Cell[] => [p.code, p.label, SENS(p)])],
    widths: [8, 62, 12, ...years.map(() => 18)],
  }));
  return buildWorkbook([info, ...sheets]);
}
