// ============================================================
// ACADIA — CHIFFRES RÉELS POUR LE TEAM OS
//
// Lecture seule de la base d'ACADIA (inscriptions, paiements confirmés,
// enquêtes) au format attendu par les indicateurs du Team OS. Aucune
// donnée personnelle ne sort d'ici : seulement des totaux par jour et
// par université.
// ============================================================

import { dayKey } from "@/lib/core/stages/workflow";
import { listReceipts } from "@/lib/server/admin/PaymentsDesk";
import { prisma } from "@/lib/server/db/prisma";
import type { AcadiaFacts, PaymentFact } from "@/lib/team/acadia";

type DayRow = { day: string; institution: string | null; count: number };

export async function readAcadiaFacts(timezone: string): Promise<AcadiaFacts> {
  // Les dates d'ACADIA sont enregistrées en UTC : la journée est celle du fuseau de l'équipe.
  const [accounts, students, activated, published, answers, receipts] = await Promise.all([
    prisma.$queryRaw<DayRow[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, NULL::text AS institution, COUNT(*)::int AS count
      FROM "User" GROUP BY 1`,
    prisma.$queryRaw<DayRow[]>`
      SELECT to_char((u."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, p."institution" AS institution, COUNT(*)::int AS count
      FROM "User" u LEFT JOIN "StudentProfile" p ON p."userId" = u."id"
      WHERE u."role" = 'student' GROUP BY 1, 2`,
    // « Activé » : l'étudiant a créé sa première enquête ou sa première interprétation.
    prisma.$queryRaw<DayRow[]>`
      SELECT to_char((f."first" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, p."institution" AS institution, COUNT(*)::int AS count
      FROM (
        SELECT "ownerId", MIN("createdAt") AS "first"
        FROM (SELECT "ownerId", "createdAt" FROM "Survey" UNION ALL SELECT "ownerId", "createdAt" FROM "JourneySession") w
        GROUP BY "ownerId"
      ) f
      JOIN "User" u ON u."id" = f."ownerId" AND u."role" = 'student'
      LEFT JOIN "StudentProfile" p ON p."userId" = u."id"
      GROUP BY 1, 2`,
    prisma.$queryRaw<DayRow[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, NULL::text AS institution, COUNT(*)::int AS count
      FROM "Survey" WHERE "publicId" IS NOT NULL GROUP BY 1`,
    prisma.$queryRaw<DayRow[]>`
      SELECT to_char((COALESCE("completedAt", "startedAt") AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS day, NULL::text AS institution, COUNT(*)::int AS count
      FROM "SurveyResponse" WHERE "status" = 'completed' GROUP BY 1`,
    listReceipts(),
  ]);

  const paid = receipts.flatMap((r) => (r.at ? [{ userId: r.userId, usd: r.usd, at: r.at }] : [])).sort((a, b) => a.at.getTime() - b.at.getTime());

  const payers = [...new Set(paid.map((p) => p.userId))];
  const profiles = await prisma.studentProfile.findMany({ where: { userId: { in: payers } }, select: { userId: true, institution: true } });
  const institutionOf = new Map(profiles.map((p) => [p.userId, p.institution]));

  return {
    accounts,
    students,
    activated,
    published,
    answers,
    payments: paid.map((p): PaymentFact => ({ payer: p.userId, usd: p.usd, day: dayKey(p.at, timezone), institution: institutionOf.get(p.userId) ?? null })),
  };
}
