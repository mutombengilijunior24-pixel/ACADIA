import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveAcadiaMember, resolveMember } from "@/lib/team/identity";

import { createTestDb, destroyTestDb, type TestDb } from "./helpers";

// Entrée dans Team OS avec la session ACADIA : sans second mot de passe,
// mais seulement pour les comptes choisis par le propriétaire.

const state = vi.hoisted(() => ({
  db: null as unknown,
  user: null as null | { id: string; email: string; role: string },
  accountAdmins: new Set<string>(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));
vi.mock("@/lib/supervision/apiAuth", () => ({ getSessionUser: async () => state.user }));
vi.mock("@/lib/server/admin/StaffService", () => ({ isAccountAdmin: async (id: string) => state.accountAdmins.has(id) }));
vi.mock("@/lib/team/db", async (original) => ({ ...(await original<typeof import("@/lib/team/db")>()), getDb: () => state.db }));

const CEO = "owner@acadia.test";

describe("resolveAcadiaMember", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => destroyTestDb(db));

  it("un administrateur de compte ne peut pas amorcer le premier CEO", async () => {
    expect(await resolveAcadiaMember(db, { email: CEO, owner: false }, CEO)).toBeNull();
    expect(await db.member.count()).toBe(0);
  });

  it("le propriétaire avec une autre adresse que celle prévue n'amorce rien", async () => {
    expect(await resolveAcadiaMember(db, { email: "autre@acadia.test", owner: true }, CEO)).toBeNull();
    expect(await db.member.count()).toBe(0);
  });

  it("le propriétaire avec l'adresse prévue devient le premier CEO, une seule fois, même en simultané", async () => {
    const results = await Promise.all([1, 2, 3].map(() => resolveAcadiaMember(db, { email: "Owner@Acadia.test", owner: true }, CEO)));
    const ids = new Set(results.map((m) => m?.id));
    expect(ids.size).toBe(1);
    expect(results[0]).toMatchObject({ role: "CEO", email: CEO, authUserId: null });
    expect(await db.member.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "MEMBER_ADDED" } })).toBe(1);
  });

  it("un compte Team OS confirmé avec la même adresse se rattache ensuite au même CEO", async () => {
    const ceo = await db.member.findUniqueOrThrow({ where: { email: CEO } });
    const linked = await resolveMember(db, { authUserId: "sb-owner", email: CEO, emailConfirmed: true }, CEO);
    expect(linked?.id).toBe(ceo.id);
    // La session ACADIA continue d'ouvrir le même membre.
    expect((await resolveAcadiaMember(db, { email: CEO, owner: true }, CEO))?.id).toBe(ceo.id);
  });

  it("un administrateur de compte entre s'il fait partie de l'équipe, pas s'il est désactivé", async () => {
    const hr = await db.member.create({ data: { email: "rh@acadia.test", name: "RH", role: "HR" } });
    expect((await resolveAcadiaMember(db, { email: "rh@acadia.test", owner: false }, CEO))?.id).toBe(hr.id);
    expect(await resolveAcadiaMember(db, { email: "inconnu@acadia.test", owner: false }, CEO)).toBeNull();
    await db.member.update({ where: { id: hr.id }, data: { active: false } });
    expect(await resolveAcadiaMember(db, { email: "rh@acadia.test", owner: false }, CEO)).toBeNull();
  });
});

describe("getSession avec la session ACADIA", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
    state.db = db;
    vi.stubEnv("TEAM_OS_BOOTSTRAP_CEO_EMAIL", CEO);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await destroyTestDb(db);
  });
  beforeEach(() => {
    state.user = null;
    state.accountAdmins.clear();
  });

  const session = async () => (await import("@/lib/team/auth")).getSession();

  it("personne de connecté : Team OS demande la connexion (ou se dit non configuré sans Supabase)", async () => {
    expect((await session()).status).toBe("not_configured");
  });

  it("un étudiant connecté à ACADIA n'ouvre rien, même avec l'adresse du CEO", async () => {
    state.user = { id: "u-student", email: CEO, role: "student" };
    expect((await session()).status).toBe("not_configured");
    expect(await db.member.count()).toBe(0);
  });

  it("le propriétaire connecté à ACADIA entre directement comme CEO", async () => {
    state.user = { id: "u-owner", email: CEO, role: "admin" };
    const s = await session();
    expect(s).toMatchObject({ status: "ok", member: { email: CEO, role: "CEO" } });
  });

  it("un administrateur de compte hors de l'équipe est refusé avec un message clair", async () => {
    state.user = { id: "u-staff", email: "staff@acadia.test", role: "student" };
    state.accountAdmins.add("u-staff");
    expect(await session()).toEqual({ status: "not_member", email: "staff@acadia.test" });
  });

  it("le même administrateur entre une fois ajouté à l'équipe avec son adresse", async () => {
    await db.member.create({ data: { email: "staff@acadia.test", name: "Staff", role: "HR" } });
    state.user = { id: "u-staff", email: "staff@acadia.test", role: "student" };
    state.accountAdmins.add("u-staff");
    expect(await session()).toMatchObject({ status: "ok", member: { email: "staff@acadia.test", role: "HR" } });
    // Retiré des administrateurs de compte dans la console : l'accès se ferme.
    state.accountAdmins.clear();
    expect((await session()).status).toBe("not_configured");
  });
});
