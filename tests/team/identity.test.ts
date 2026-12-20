import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveMember } from "@/lib/team/identity";

import { createTestDb, type TestDb, destroyTestDb } from "./helpers";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await destroyTestDb(db);
});

describe("liaison Supabase Auth → membre Team OS", () => {
  it("amorce le premier CEO uniquement avec l'email configuré et vérifié", async () => {
    const unverified = await resolveMember(db, { authUserId: "u-0", email: "ceo@acadia.test", emailConfirmed: false }, "ceo@acadia.test");
    expect(unverified).toBeNull();

    const stranger = await resolveMember(db, { authUserId: "u-x", email: "x@evil.test", emailConfirmed: true }, "ceo@acadia.test");
    expect(stranger).toBeNull();

    const ceo = await resolveMember(db, { authUserId: "u-1", email: "CEO@acadia.test", emailConfirmed: true }, "ceo@acadia.test");
    expect(ceo).toMatchObject({ role: "CEO", email: "ceo@acadia.test", authUserId: "u-1" });

    // L'amorçage ne fonctionne plus dès qu'un membre existe.
    await db.member.update({ where: { id: ceo!.id }, data: { authUserId: "u-1" } });
    const second = await resolveMember(db, { authUserId: "u-2", email: "ceo2@acadia.test", emailConfirmed: true }, "ceo2@acadia.test");
    expect(second).toBeNull();
  });

  it("lie un membre invité par email lors de sa première connexion", async () => {
    const invited = await db.member.create({ data: { email: "brand@acadia.test", name: "Brand", role: "BRAND_CREATOR" } });
    const linked = await resolveMember(db, { authUserId: "u-brand", email: "brand@acadia.test", emailConfirmed: true });
    expect(linked?.id).toBe(invited.id);
    const again = await resolveMember(db, { authUserId: "u-brand", email: "brand@acadia.test", emailConfirmed: true });
    expect(again?.id).toBe(invited.id);
  });

  it("refuse un second compte Supabase sur un membre déjà lié", async () => {
    const hijack = await resolveMember(db, { authUserId: "u-other", email: "brand@acadia.test", emailConfirmed: true });
    expect(hijack).toBeNull();
  });

  it("première connexion avec requêtes simultanées : un seul lien, aucune erreur", async () => {
    const invited = await db.member.create({ data: { email: "race@acadia.test", name: "Race", role: "HR" } });
    const results = await Promise.all(
      [1, 2, 3].map(() => resolveMember(db, { authUserId: "u-race", email: "race@acadia.test", emailConfirmed: true })),
    );
    expect(results.map((member) => member?.id)).toEqual([invited.id, invited.id, invited.id]);
    expect(await db.auditLog.count({ where: { entityId: invited.id, action: "MEMBER_UPDATED" } })).toBe(1);
  });

  it("refuse un membre désactivé", async () => {
    await db.member.update({ where: { email: "brand@acadia.test" }, data: { active: false } });
    expect(await resolveMember(db, { authUserId: "u-brand", email: "brand@acadia.test", emailConfirmed: true })).toBeNull();
  });
});
