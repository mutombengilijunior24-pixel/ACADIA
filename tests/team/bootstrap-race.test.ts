import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveMember } from "@/lib/team/identity";

import { createTestDb, destroyTestDb, type TestDb } from "./helpers";

// Base vide dédiée : l'amorçage du CEO n'est possible que lorsqu'aucun membre n'existe.
let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await destroyTestDb(db);
});

describe("amorçage du CEO sous connexions simultanées (bug observé en réel)", () => {
  it("crée un seul CEO et renvoie ce même membre à toutes les requêtes", async () => {
    const identity = { authUserId: "u-ceo-race", email: "ceo@acadia.test", emailConfirmed: true };
    const results = await Promise.all([1, 2, 3, 4].map(() => resolveMember(db, identity, "ceo@acadia.test")));
    const ids = new Set(results.map((member) => member?.id));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toBeTruthy();
    expect(await db.member.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "MEMBER_ADDED" } })).toBe(1);
  });
});
