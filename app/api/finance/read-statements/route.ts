// ============================================================
// ACADIA — GESTION FINANCIÈRE : LECTURE D'UN PDF OU D'UNE PHOTO
//
// Reçoit un PDF, ou UNE photo à la fois (4 Mo au plus), et renvoie ce
// que l'IA a recopié. Rien n'est enregistré : ni le document, ni les
// montants. L'étudiant vérifie tout dans son navigateur.
// ============================================================

import { readStatementFile, type StatementFile, type StatementPart } from "@/lib/ai/openai/StatementReadingAI";
import { mergeSources, READING_LIMITS, sourceFromReading } from "@/lib/core/finance/aiReading";
import { logAudit } from "@/lib/server/audit/AuditLog";
import { prisma } from "@/lib/server/db/prisma";
import { getSessionUser, unauthorized } from "@/lib/supervision/apiAuth";

export const runtime = "nodejs";
export const maxDuration = 60;

const ACTION = "FINANCE_STATEMENT_READ" as const;
const PARTS: StatementPart[] = ["bilan", "cr", "tft"];
const PART_NAME: Record<StatementPart, string> = { bilan: "Le bilan", cr: "Le compte de résultat", tft: "Le tableau des flux de trésorerie" };
const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Type réel du fichier, d'après ses premiers octets (jamais d'après son nom). */
function fileKind(b: Uint8Array): Pick<StatementFile, "kind" | "mime"> | null {
  const starts = (...bytes: number[]) => bytes.every((v, i) => b[i] === v);
  if (starts(0x25, 0x50, 0x44, 0x46)) return { kind: "pdf", mime: "application/pdf" };
  if (starts(0xff, 0xd8, 0xff)) return { kind: "image", mime: "image/jpeg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { kind: "image", mime: "image/png" };
  if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { kind: "image", mime: "image/webp" };
  return null;
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (Number(request.headers.get("content-length") ?? 0) > READING_LIMITS.maxBytes + 64 * 1024) return refuse("Fichier trop lourd : 4 Mo au plus.", 413);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const page = Math.min(READING_LIMITS.maxPhotos, Math.max(1, Math.trunc(Number(form?.get("page") ?? 1)) || 1));
  if (!(file instanceof File) || !file.size) return refuse("Aucun fichier reçu.", 400);
  if (file.size > READING_LIMITS.maxBytes) return refuse("Fichier trop lourd : 4 Mo au plus.", 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = fileKind(bytes);
  if (!kind) return refuse("Format non reconnu : envoyez un PDF ou une photo (JPEG, PNG).", 415);
  if (kind.kind === "pdf") {
    // Comptage indicatif : certains PDF compressent la liste des pages, la lecture se fait alors quand même.
    const pages = bytes.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
    if (pages > READING_LIMITS.maxPdfPages) return refuse(`Ce PDF a ${pages} pages : gardez seulement celles du bilan, du compte de résultat et du tableau des flux (${READING_LIMITS.maxPdfPages} au plus).`, 413);
  }

  // Compté en base : la limite tient quel que soit le serveur qui répond.
  const used = await prisma.auditLog.count({ where: { actorId: user.id, action: ACTION, timestamp: { gte: new Date(Date.now() - 86_400_000) } } });
  if (used >= READING_LIMITS.readingsPerDay) return refuse("Nombre de lectures atteint pour aujourd'hui. Vous pouvez remplir le modèle Excel ou saisir vos montants.", 429);
  await logAudit({ actorId: user.id, action: ACTION, entityType: "FinanceStatement", metadata: { kind: kind.kind, bytes: file.size } });

  const document: StatementFile = { ...kind, base64: bytes.toString("base64") };
  // PDF : un état par appel, en parallèle, pour rester dans le temps imparti même avec un long document.
  const parts: Array<StatementPart | null> = kind.kind === "pdf" ? PARTS : [null];
  const results = await Promise.allSettled(parts.map((part) => readStatementFile(document, part, user.id)));
  const read = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!read.length) return refuse("La lecture automatique est momentanément indisponible. Votre travail n'est pas bloqué : remplissez le modèle Excel ou saisissez vos montants.", 502);
  const source = mergeSources(read.map((r) => sourceFromReading(r, kind.kind === "image" ? page : null)));
  results.forEach((r, i) => {
    if (r.status === "rejected" && parts[i]) source.notes.push(`${PART_NAME[parts[i]!]} n'a pas pu être lu : réessayez, ou saisissez ses montants dans la grille.`);
  });
  if (!source.lines.some((l) => Object.keys(l.amounts).length)) return refuse("Aucun montant d'état financier n'a été trouvé sur ce document. Vérifiez la netteté, ou choisissez la bonne page.", 422);
  return Response.json({ source }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
