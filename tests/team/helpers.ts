import fs from "node:fs";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";

import { PrismaClient } from "@/lib/generated/team/client";
import type { TeamRole } from "@/lib/generated/team/enums";
import { loadActor, type OrgContext } from "@/lib/team/context";
import type { Actor } from "@/lib/team/rbac";
import { seedConfiguration } from "@/lib/team/seedConfig";

// L'adaptateur PGlite est typé pour une version plus récente de Prisma ; son contrat d'exécution est le même.
type PrismaAdapter = NonNullable<ConstructorParameters<typeof PrismaClient>[0]>["adapter"];

function migrationSql(): string[] {
  const migrationsDir = path.join(process.cwd(), "prisma", "team", "migrations");
  return fs
    .readdirSync(migrationsDir)
    .sort()
    .map((entry) => path.join(migrationsDir, entry, "migration.sql"))
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.readFileSync(file, "utf8"));
}

/**
 * Base de test initialisée avec la VRAIE migration de production, puis la
 * configuration par défaut (templates + KPI). Aucune donnée fictive hors tests.
 * PostgreSQL embarqué (PGlite) : aucune base distante n'est jamais touchée par les tests.
 */
export async function createTestDb() {
  const pg = new PGlite();
  for (const sql of migrationSql()) await pg.exec(sql);
  const db = new PrismaClient({ adapter: new PrismaPGlite(pg) as unknown as PrismaAdapter });
  await seedConfiguration(db);
  return db;
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export async function destroyTestDb(db: TestDb) {
  await db.$disconnect();
}

/** Mercredi 7 octobre 2026, Lubumbashi. */
export const NOW = new Date("2026-10-07T08:00:00Z");

export const ORG: OrgContext = {
  timezone: "Africa/Lubumbashi",
  weeklyReviewDay: 5,
  currency: "USD",
  today: "2026-10-07",
};

export function orgOn(today: string): OrgContext {
  return { ...ORG, today };
}

let sequence = 0;

/** Fixture contrôlée : crée une personne (et son appartenance aux équipes) puis renvoie son acteur. */
export async function makeMember(
  db: TestDb,
  role: TeamRole,
  options: { teams?: string[]; leads?: string[]; name?: string } = {},
): Promise<Actor> {
  sequence += 1;
  const member = await db.member.create({
    data: {
      email: `fixture-${sequence}-${role.toLowerCase()}@test.acadia.local`,
      name: options.name ?? `${role} ${sequence}`,
      role,
      memberships: {
        create: [
          ...(options.teams ?? []).map((teamId) => ({ teamId, isLead: false })),
          ...(options.leads ?? []).map((teamId) => ({ teamId, isLead: true })),
        ],
      },
    },
  });
  const actor = await loadActor(db, member.id);
  if (!actor) throw new Error("fixture actor");
  return actor;
}

export async function makeTeam(db: TestDb, name?: string) {
  sequence += 1;
  return db.team.create({ data: { name: name ?? `Équipe ${sequence}` } });
}
