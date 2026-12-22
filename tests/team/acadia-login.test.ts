import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { acadiaAccess, acadiaLink, resolveAcadiaMember, resolveMember, type AcadiaAccount } from "@/lib/team/identity";
import { approveAcadiaAccount } from "@/lib/team/services/members";

import { loadActor } from "@/lib/team/context";

import { createTestDb, destroyTestDb, type TestDb } from "./helpers";

const actorFor = async (db: TestDb, id: string) => (await loadActor(db, id))!;

// Entrée dans Team OS avec son compte ACADIA : même adresse, même mot de passe.
// ACADIA ne vérifie pas les adresses : un compte créé après l'ajout attend une autorisation.

const state = vi.hoisted(() => ({
  db: null as unknown,
  user: null as null | { id: string; email: string; role: string; createdAt: string },
  accountAdmins: new Set<string>(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));
vi.mock("@/lib/supervision/apiAuth", () => ({ getSessionUser: async () => state.user }));
vi.mock("@/lib/server/admin/StaffService", () => ({ isAccountAdmin: async (id: string) => state.accountAdmins.has(id) }));
vi.mock("@/lib/team/db", async (original) => ({ ...(await original<typeof import("@/lib/team/db")>()), getDb: () => state.db }));

const CEO = "owner@acadia.test";
const LONG_AGO = new Date("2026-01-01T00:00:00Z");
const account = (over: Partial<AcadiaAccount> = {}): AcadiaAccount => ({ id: "u-1", email: "x@acadia.test", createdAt: LONG_AGO, owner: false, staff: false, ...over });

describe("acadiaAccess : qui entre avec son compte ACADIA", () => {
  const added = new Date("2026-12-01T00:00:00Z");
  const member = { active: true, createdAt: added, authUserId: null as string | null };

  it("compte ACADIA qui existait avant l'ajout à l'équipe : il entre", () => {
    expect(acadiaAccess(member, account())).toBe("ok");
  });
  it("compte créé après l'ajout : autorisation demandée (imposteur possible)", () => {
    expect(acadiaAccess(member, account({ createdAt: new Date("2026-12-02T00:00:00Z") }))).toBe("needs_approval");
  });
  it("compte autorisé une fois par le CEO ou les RH : il entre", () => {
    expect(acadiaAccess({ ...member, authUserId: acadiaLink("u-new") }, account({ id: "u-new", createdAt: new Date("2026-12-02T00:00:00Z") }))).toBe("ok");
  });
  it("un autre compte ACADIA avait été autorisé : nouvelle autorisation demandée", () => {
    expect(acadiaAccess({ ...member, authUserId: acadiaLink("u-old") }, account({ id: "u-new" }))).toBe("needs_approval");
  });
  it("propriétaire ou administrateur de compte : il entre même avec un compte récent", () => {
    const recent = new Date("2026-12-02T00:00:00Z");
    expect(acadiaAccess(member, account({ createdAt: recent, owner: true }))).toBe("ok");
    expect(acadiaAccess(member, account({ createdAt: recent, staff: true }))).toBe("ok");
  });
  it("membre désactivé : refusé", () => {
    expect(acadiaAccess({ ...member, active: false }, account({ owner: true }))).toBe("inactive");
  });
});

describe("resolveAcadiaMember", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => destroyTestDb(db));

  it("seul le propriétaire, avec l'adresse prévue, amorce le premier CEO", async () => {
    expect(await resolveAcadiaMember(db, account({ email: CEO, staff: true }), CEO)).toEqual({ refused: "not_in_team" });
    expect(await resolveAcadiaMember(db, account({ email: "autre@acadia.test", owner: true }), CEO)).toEqual({ refused: "not_in_team" });
    expect(await db.member.count()).toBe(0);
  });

  it("le premier CEO n'est créé qu'une fois, même en simultané", async () => {
    const results = await Promise.all([1, 2, 3].map(() => resolveAcadiaMember(db, account({ email: "Owner@Acadia.test", owner: true }), CEO)));
    const ids = new Set(results.map((r) => ("member" in r ? r.member.id : null)));
    expect(ids.size).toBe(1);
    expect(results[0]).toMatchObject({ member: { role: "CEO", email: CEO, authUserId: null } });
    expect(await db.member.count()).toBe(1);
  });

  it("un compte Team OS confirmé avec la même adresse se rattache au même CEO", async () => {
    const ceo = await db.member.findUniqueOrThrow({ where: { email: CEO } });
    expect((await resolveMember(db, { authUserId: "sb-owner", email: CEO, emailConfirmed: true }, CEO))?.id).toBe(ceo.id);
    expect(await resolveAcadiaMember(db, account({ email: CEO, owner: true }), CEO)).toMatchObject({ member: { id: ceo.id } });
  });

  it("membre ordinaire : il entre avec son compte ACADIA déjà existant, sans être administrateur", async () => {
    const m = await db.member.create({ data: { email: "marketing@acadia.test", name: "Marketing", role: "BRAND_CREATOR" } });
    expect(await resolveAcadiaMember(db, account({ id: "u-mk", email: "marketing@acadia.test" }), CEO)).toMatchObject({ member: { id: m.id } });
    expect(await resolveAcadiaMember(db, account({ id: "u-x", email: "inconnu@acadia.test" }), CEO)).toEqual({ refused: "not_in_team" });
  });

  it("compte créé après l'ajout : refusé, puis ouvert une fois autorisé par le CEO", async () => {
    const m = await db.member.create({ data: { email: "nouveau@acadia.test", name: "Nouveau", role: "MEMBER" } });
    const late = account({ id: "u-late", email: "nouveau@acadia.test", createdAt: new Date(m.createdAt.getTime() + 60_000) });
    expect(await resolveAcadiaMember(db, late, CEO)).toEqual({ refused: "needs_approval" });

    const ceo = await actorFor(db, (await db.member.findUniqueOrThrow({ where: { email: CEO } })).id);
    await approveAcadiaAccount(db, ceo, m.id, "u-late");
    expect(await resolveAcadiaMember(db, late, CEO)).toMatchObject({ member: { id: m.id } });
    expect(await db.auditLog.count({ where: { entityId: m.id, action: "MEMBER_UPDATED" } })).toBe(1);
  });

  it("seuls le CEO et les RH autorisent ; un membre désactivé reste fermé", async () => {
    const m = await db.member.create({ data: { email: "rh2@acadia.test", name: "RH2", role: "HR" } });
    const brand = await actorFor(db, (await db.member.findUniqueOrThrow({ where: { email: "marketing@acadia.test" } })).id);
    await expect(approveAcadiaAccount(db, brand, m.id, "u-rh2")).rejects.toThrow();
    await db.member.update({ where: { id: m.id }, data: { active: false } });
    expect(await resolveAcadiaMember(db, account({ id: "u-rh2", email: "rh2@acadia.test" }), CEO)).toEqual({ refused: "inactive" });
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
  const old = LONG_AGO.toISOString();

  it("personne de connecté : rien ne s'ouvre", async () => {
    expect((await session()).status).toBe("not_configured");
  });

  it("un étudiant hors de l'équipe : refus clair, même avec l'adresse du CEO, et aucun CEO créé", async () => {
    state.user = { id: "u-student", email: CEO, role: "student", createdAt: old };
    expect(await session()).toEqual({ status: "not_member", email: CEO, reason: "not_in_team", via: "acadia" });
    expect(await db.member.count()).toBe(0);
  });

  it("le propriétaire entre directement comme CEO", async () => {
    state.user = { id: "u-owner", email: CEO, role: "admin", createdAt: old };
    expect(await session()).toMatchObject({ status: "ok", member: { email: CEO, role: "CEO" } });
  });

  it("un membre de l'équipe entre avec son compte ACADIA habituel", async () => {
    await db.member.create({ data: { email: "partenariats@acadia.test", name: "Partenariats", role: "BUSINESS_DEVELOPMENT" } });
    state.user = { id: "u-bd", email: "partenariats@acadia.test", role: "student", createdAt: old };
    expect(await session()).toMatchObject({ status: "ok", member: { email: "partenariats@acadia.test", role: "BUSINESS_DEVELOPMENT" } });
  });

  it("compte ACADIA créé après l'ajout : refus avec la raison, pour afficher quoi faire", async () => {
    const m = await db.member.create({ data: { email: "tard@acadia.test", name: "Tard", role: "MEMBER" } });
    state.user = { id: "u-tard", email: "tard@acadia.test", role: "student", createdAt: new Date(m.createdAt.getTime() + 60_000).toISOString() };
    expect(await session()).toEqual({ status: "not_member", email: "tard@acadia.test", reason: "needs_approval", via: "acadia" });
    // Administrateur de compte ajouté dans la console : choisi par le propriétaire, il entre.
    state.accountAdmins.add("u-tard");
    expect((await session()).status).toBe("ok");
  });
});
