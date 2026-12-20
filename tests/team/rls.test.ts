/**
 * RLS au niveau PostgreSQL (pas au niveau des services).
 *
 * Reproduit la configuration Supabase : les rôles `anon` et `authenticated`
 * (utilisés par PostgREST avec la clé publique) reçoivent par défaut tous les
 * privilèges sur les tables du schéma `public`. La migration Team OS active RLS
 * sans aucune policy : PostgreSQL doit donc tout refuser à ces rôles, alors que
 * le rôle propriétaire (Prisma côté serveur) garde l'accès.
 */
import fs from "node:fs";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let pg: PGlite;
let tables: string[];

beforeAll(async () => {
  pg = new PGlite();
  const dir = path.join(process.cwd(), "prisma", "team", "migrations");
  for (const entry of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, entry, "migration.sql");
    if (fs.existsSync(file)) await pg.exec(fs.readFileSync(file, "utf8"));
  }
  // Équivalent des GRANT par défaut de Supabase sur le schéma public.
  await pg.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
  `);
  // Données réelles écrites par le propriétaire (comme Prisma).
  await pg.exec(`
    INSERT INTO team_members (id, email, name, role, "updatedAt") VALUES ('m1', 'a@acadia.test', 'A', 'CEO', now());
    INSERT INTO team_daily_reports (id, "memberId", date, activities, results, "updatedAt")
      VALUES ('r1', 'm1', '2026-10-07', '{}', '{}', now());
  `);
  const rows = await pg.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND (tablename LIKE 'team\\_%' OR tablename IN ('audit_logs','product_events','notifications'))",
  );
  tables = rows.rows.map((row) => row.tablename);
});

afterAll(async () => {
  await pg.close();
});

// En mode base réelle, la RLS est vérifiée directement sur Supabase (voir rapport) ; ce fichier reste sur PGlite.
describe("RLS PostgreSQL sur les tables Team OS", () => {
  it("couvre les 20 tables et RLS est activé sur chacune", async () => {
    expect(tables).toHaveLength(20);
    const rls = await pg.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY($1)`,
      [tables],
    );
    expect(rls.rows.filter((row) => !row.relrowsecurity)).toEqual([]);
  });

  for (const role of ["anon", "authenticated"]) {
    it(`${role} : SELECT ne renvoie aucune ligne, même avec les GRANT Supabase`, async () => {
      await pg.exec(`SET ROLE ${role}`);
      try {
        for (const table of tables) {
          const result = await pg.query(`SELECT * FROM "${table}"`);
          expect(result.rows, table).toHaveLength(0);
        }
      } finally {
        await pg.exec("RESET ROLE");
      }
    });

    it(`${role} : INSERT est refusé par la politique RLS`, async () => {
      await pg.exec(`SET ROLE ${role}`);
      try {
        await expect(
          pg.query(`INSERT INTO team_members (id, email, name, role, "updatedAt") VALUES ('x', 'x@x.x', 'x', 'CEO', now())`),
        ).rejects.toThrow(/row-level security/);
        await expect(
          pg.query(`INSERT INTO audit_logs (id, action, "entityType", "entityId") VALUES ('x', 'FAKE', 'X', 'x')`),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await pg.exec("RESET ROLE");
      }
    });

    it(`${role} : UPDATE et DELETE n'affectent aucune ligne`, async () => {
      await pg.exec(`SET ROLE ${role}`);
      try {
        const updated = await pg.query(`UPDATE team_members SET role = 'MEMBER' WHERE id = 'm1'`);
        const deleted = await pg.query(`DELETE FROM team_daily_reports WHERE id = 'r1'`);
        expect(updated.affectedRows).toBe(0);
        expect(deleted.affectedRows).toBe(0);
      } finally {
        await pg.exec("RESET ROLE");
      }
    });
  }

  it("le propriétaire (Prisma serveur) conserve l'accès et les données sont intactes", async () => {
    const member = await pg.query<{ role: string }>("SELECT role FROM team_members WHERE id = 'm1'");
    const report = await pg.query("SELECT id FROM team_daily_reports WHERE id = 'r1'");
    expect(member.rows[0]?.role).toBe("CEO");
    expect(report.rows).toHaveLength(1);
  });
});
