"use client";

import { useRef, useState } from "react";
import { Camera, Download, FileSpreadsheet, Loader2 } from "lucide-react";

import { buttonClass, Notice, Section } from "@/components/data/ui";
import { parseCsv, detectDelimiter } from "@/lib/core/data/csv";
import { decodeText, detectFormat } from "@/lib/core/data/importer";
import { DEFAULT_IMPORT_LIMITS } from "@/lib/core/data/limits";
import { readXlsx } from "@/lib/core/data/xlsx";
import { buildProposal, mergeSources, READING_LIMITS, readStatementSheets, withReadingChecks, type FinanceDossier, type StatementProposal, type StatementSource, type TableSheet } from "@/lib/core/finance";
import { statementTemplate } from "@/lib/core/finance/template";

import { ImportReview } from "./ImportReview";

const LIMITS = { ...DEFAULT_IMPORT_LIMITS, maxFileBytes: 10 * 1024 * 1024 };

/** Classeur ou CSV lu dans le navigateur : le fichier n'est ni envoyé ni enregistré. */
async function readTable(file: File): Promise<{ ok: true; sheets: TableSheet[] } | { ok: false; error: string }> {
  if (file.size > LIMITS.maxFileBytes) return { ok: false, error: "Ce fichier dépasse 10 Mo : gardez seulement les feuilles de vos états financiers." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = detectFormat(file.name, bytes);
  if (!format.ok) return { ok: false, error: format.issue.message };
  if (format.format === "xlsx") {
    const book = await readXlsx(bytes, LIMITS);
    return book.ok ? book : { ok: false, error: book.issue.message };
  }
  const decoded = decodeText(bytes);
  if (!decoded.ok) return { ok: false, error: decoded.issue.message };
  const parsed = parseCsv(decoded.text, detectDelimiter(decoded.text)?.delimiter ?? ";");
  return parsed.ok ? { ok: true, sheets: [{ name: file.name.replace(/\.[^.]+$/, ""), rows: parsed.records.map((r) => r.fields) }] } : { ok: false, error: parsed.error.message };
}

const MAX_SIDE = 2200;

/** Photo redressée selon son orientation et allégée avant l'envoi : une photo de téléphone dépasse souvent 4 Mo. */
async function lightPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("photo"))), "image/jpeg", 0.85));
}

async function readWithAi(file: Blob, name: string, page: number): Promise<{ ok: true; source: StatementSource } | { ok: false; error: string }> {
  const form = new FormData();
  form.set("file", file, name);
  form.set("page", String(page));
  try {
    const res = await fetch("/api/finance/read-statements", { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as { source?: StatementSource; error?: string };
    return res.ok && data.source ? { ok: true, source: data.source } : { ok: false, error: data.error ?? "La lecture automatique n'a pas abouti. Réessayez dans un instant." };
  } catch {
    return { ok: false, error: "Connexion au serveur impossible. Vérifiez votre connexion, puis réessayez." };
  }
}

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([statementTemplate(new Date().getFullYear() - 1) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "ACADIA - modele etats financiers SYSCOHADA.xlsx";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Importer ses états financiers depuis un fichier, puis les relire avant de remplir la grille. */
export function ImportStatements({ dossier, fromScratch, onApply }: { dossier: FinanceDossier; fromScratch: boolean; onApply: (dossier: FinanceDossier) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<{ proposal: StatementProposal; fileName: string; origin: "import" | "ia" } | null>(null);

  const open = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const table = await readTable(file);
      if (!table.ok) return setError(table.error);
      const source = readStatementSheets(table.sheets, file.name);
      if (!source.ok) return setError(source.error);
      setRead({ proposal: buildProposal(source.source), fileName: file.name, origin: "import" });
    } catch {
      setError("Ce fichier n'a pas pu être lu. Enregistrez-le à nouveau au format Excel (.xlsx), puis réessayez.");
    } finally {
      setBusy(false);
    }
  };

  /** PDF, ou une ou plusieurs photos (une page par photo), lus un par un. */
  const scan = async (files: File[]) => {
    setError(null);
    const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (pdfs.length && files.length > 1) return setError("Choisissez un seul PDF, ou seulement des photos.");
    if (files.length > READING_LIMITS.maxPhotos) return setError(`${READING_LIMITS.maxPhotos} photos au plus : une par page d'état financier.`);
    if (pdfs[0] && pdfs[0].size > READING_LIMITS.maxBytes) return setError("Ce PDF dépasse 4 Mo : gardez seulement les pages de vos états, ou envoyez une photo de chaque page.");
    setBusy(true);
    try {
      const sources: StatementSource[] = [];
      const failed: string[] = [];
      for (const [i, file] of files.entries()) {
        setProgress(files.length > 1 ? `Lecture de la photo ${i + 1} sur ${files.length}…` : "Lecture du document…");
        const body = pdfs.length ? file : await lightPhoto(file).catch(() => null);
        const result = body ? await readWithAi(body, pdfs.length ? "etats.pdf" : `page-${i + 1}.jpg`, i + 1) : ({ ok: false, error: "Cette photo n'a pas pu être ouverte : envoyez-la au format JPEG." } as const);
        if (result.ok) sources.push(result.source);
        else failed.push(files.length > 1 ? `Photo ${i + 1} : ${result.error}` : result.error);
      }
      if (!sources.length) return setError(failed[0] ?? "Aucun document lu.");
      const merged = mergeSources(sources);
      const proposal = withReadingChecks(buildProposal({ ...merged, notes: [...failed, ...merged.notes] }));
      setRead({ proposal, fileName: files.length > 1 ? `${files.length} photos` : files[0].name, origin: "ia" });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (read) return <ImportReview key={read.fileName} proposal={read.proposal} fileName={read.fileName} origin={read.origin} dossier={dossier} fromScratch={fromScratch} onCancel={() => setRead(null)} onApply={onApply} />;
  return (
    <Section title="Importer mes états financiers" description="ACADIA reconnaît les postes du SYSCOHADA révisé et vous montre tout ce qu'il a lu avant de remplir votre grille.">
      <div className="space-y-4">
        {error ? (
          <Notice tone="error" title="Fichier non lu">
            {error}
          </Notice>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv"
          className="sr-only"
          aria-label="Fichier Excel ou CSV de mes états financiers"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void open(file);
          }}
        />
        <input
          ref={scanRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          aria-label="PDF ou photos de mes états financiers"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void scan(files);
          }}
        />
        <div className="flex flex-wrap gap-3" aria-live="polite">
          <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <FileSpreadsheet size={18} aria-hidden />} {busy ? (progress ?? "Lecture en cours…") : "Choisir mon fichier Excel"}
          </button>
          <button type="button" className={buttonClass.secondary} disabled={busy} onClick={() => scanRef.current?.click()}>
            <Camera size={18} aria-hidden /> Lire un PDF ou des photos
          </button>
          <button type="button" className={buttonClass.secondary} onClick={downloadTemplate}>
            <Download size={18} aria-hidden /> Télécharger le modèle à remplir
          </button>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>
            <span className="font-semibold text-slate-800">Excel, la voie la plus sûre :</span> le fichier est lu sur votre appareil, sans être envoyé. Si votre présentation est inhabituelle, recopiez vos montants dans le modèle.
          </li>
          <li>
            <span className="font-semibold text-slate-800">PDF ou photos :</span> le document est envoyé à un service d&apos;intelligence artificielle pour être lu, et ACADIA ne le conserve pas. Un chiffre peut être mal lu : vous vérifierez chaque montant. Prenez une photo nette et droite par page.
          </li>
        </ul>
      </div>
    </Section>
  );
}
