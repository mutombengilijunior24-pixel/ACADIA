import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// ============================================================
// Parcours complet de paiement sur un vrai PostgreSQL LOCAL.
// Lancé seulement si ACADIA_TEST_DATABASE_URL désigne une base locale
// jetable (déjà migrée) ; jamais une base distante.
// ============================================================

const URL_TEST = process.env.ACADIA_TEST_DATABASE_URL ?? "";
const local = /@(127\.0\.0\.1|localhost):\d+\//.test(URL_TEST);

const session = vi.hoisted(() => ({ user: null as { id: string; role: string } | null }));
vi.mock("@/lib/supervision/apiAuth", () => ({
  getSessionUser: async () => session.user,
  unauthorized: () => Response.json({ error: "Non authentifié" }, { status: 401 }),
  forbidden: (message: string) => Response.json({ error: message }, { status: 403 }),
  notFound: (message = "Introuvable") => Response.json({ error: message }, { status: 404 }),
}));

const MOMO = "+243810000001";
const SUBJECT = "Effet de l'inflation sur le pouvoir d'achat des ménages à Lubumbashi";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (body: unknown, method = "POST") => new Request("http://local/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe.skipIf(!local)("paiement ACADIA (base locale)", () => {
  type Prisma = typeof import("@/lib/server/db/prisma");
  type Access = typeof import("@/lib/server/billing/AccessService");
  let prisma: Prisma["prisma"];
  let access: Access;
  let desk: typeof import("@/lib/server/admin/PaymentsDesk");
  let staff: typeof import("@/lib/server/admin/StaffService");
  let support: typeof import("@/lib/server/admin/SupportService");
  let store: typeof import("@/lib/server/survey/SurveyStore");
  let n = 0;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL_TEST;
    process.env.DIRECT_URL = URL_TEST;
    ({ prisma } = await import("@/lib/server/db/prisma"));
    // Ces tests vident des tables : on vérifie auprès du serveur lui-même qu'il s'agit de la base locale jetable.
    const [where] = await prisma.$queryRaw<{ db: string; host: string | null }[]>`SELECT current_database() AS db, host(inet_server_addr()) AS host`;
    if (!where.db.endsWith("_test") || !["127.0.0.1", "::1", null].includes(where.host)) throw new Error(`Base refusée pour les tests : ${where.db}`);
    access = await import("@/lib/server/billing/AccessService");
    desk = await import("@/lib/server/admin/PaymentsDesk");
    staff = await import("@/lib/server/admin/StaffService");
    support = await import("@/lib/server/admin/SupportService");
    store = await import("@/lib/server/survey/SurveyStore");
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`TRUNCATE "User", "Payment", "Entitlement", "StageSetting", "AuditLog" CASCADE`);
    await prisma.stageSetting.create({ data: { key: "momo_accounts", value: JSON.stringify([{ operator: "mpesa", number: MOMO, name: "ACADIA", active: true }]) } });
  });

  const user = async (role = "student", firstName = "Grâce") => {
    const u = await prisma.user.create({ data: { email: `u${++n}@acadia.test`, passwordHash: "x", role, firstName, lastName: "Test" } });
    return { id: u.id, role };
  };
  const survey = async (ownerId: string, title = SUBJECT) =>
    prisma.survey.create({ data: { ownerId, title, questions: { create: [{ type: "boolean", text: "Votre revenu suffit-il ?", order: 0, options: { create: [{ label: "Oui", value: "oui" }, { label: "Non", value: "non" }] } }] } } });
  const journey = async (ownerId: string, title = SUBJECT, payload: object = {}) =>
    prisma.journeySession.create({ data: { id: crypto.randomUUID(), ownerId, title, payload: JSON.stringify({ research: { title }, ...payload }) } });
  const stage = async (userId: string, patch: object = {}) =>
    prisma.stageApplication.create({
      data: { userId, type: "academique", lastName: "Ilunga", postName: "Kabwe", firstName: "Sarah", phone: "+243812345678", email: "stage@acadia.test", university: "UNILU", faculty: "economie_gestion", department: "Gestion", level: "L3", skills: "[]", objectives: "Apprendre", consentAt: new Date(), ...patch },
    });
  const turnOn = async (ownerId: string, patch = {}) => access.setBillingSettings(ownerId, { ...(await access.getBillingSettings()), active: true, ...patch });
  const declare = (u: { id: string; role: string }, key: "QUESTIONNAIRE" | "INTERPRETATION", scope: string, transactionId: string) => access.declareAccessPayment(u, { key, scope, account: MOMO, senderPhone: "+243812345678", transactionId });

  it("éteint : tout est ouvert ; à l'allumage, les travaux aboutis restent ouverts et les brouillons deviennent payants", async () => {
    const owner = await user("admin");
    const student = await user();
    const draft = await survey(student.id);
    const online = await survey(student.id, "Enquête déjà en ligne");
    await store.publishSurvey(online.id);
    const seen = await journey(student.id, SUBJECT, { hadResults: true });
    const started = await journey(student.id, "Travail commencé sans résultat");
    const q = (id: string) => access.hasAccess(student, "QUESTIONNAIRE", { kind: "survey", id });
    const i = (id: string) => access.hasAccess(student, "INTERPRETATION", { kind: "journey", id });

    expect(await q(draft.id)).toBe(true);
    const { keptOpen } = await turnOn(owner.id);
    expect(keptOpen).toBe(2);
    expect([await q(draft.id), await q(online.id), await i(seen.id), await i(started.id)]).toEqual([false, true, true, false]);
    // Éteindre puis rallumer ne crée pas de doublon.
    await access.setBillingSettings(owner.id, { ...(await access.getBillingSettings()), active: false });
    expect(await q(draft.id)).toBe(true);
    expect((await turnOn(owner.id)).keptOpen).toBe(0);
  });

  it("questionnaire : refus 402, déclaration, confirmation par un administrateur de compte, publication automatique", async () => {
    const owner = await user("admin");
    const helper = await user("student", "Aline");
    const student = await user();
    await turnOn(owner.id);
    await staff.saveStaff(owner.id, { userId: helper.id, displayName: "Aline", phone: "+243856445612", showAsContact: true, active: true });
    const s = await survey(student.id);
    const { POST: publish } = await import("@/app/api/survey/[id]/publish/route");
    session.user = student;

    const refused = await publish(new Request("http://local/x", { method: "POST" }), ctx(s.id));
    expect(refused.status).toBe(402);
    expect(await refused.json()).toMatchObject({ code: "payment_required" });
    expect((await prisma.survey.findUniqueOrThrow({ where: { id: s.id } })).publicId).toBeNull();

    const closed = await access.getAccess(student, "QUESTIONNAIRE", { kind: "survey", id: s.id });
    expect(closed).toMatchObject({ granted: false, offer: { priceUsd: 3.79, subject: SUBJECT, contacts: [{ name: "Aline", phone: "+243856445612" }], declaration: null } });
    const waiting = await declare(student, "QUESTIONNAIRE", `survey:${s.id}`, "TX0001");
    expect(waiting).toMatchObject({ granted: false, offer: { declaration: { status: "a_verifier", amountUsd: 3.79 } } });
    // Déclarer ne suffit jamais à ouvrir l'accès.
    expect((await publish(new Request("http://local/x", { method: "POST" }), ctx(s.id))).status).toBe(402);

    const [row] = await desk.listDesk("a_verifier", "");
    expect(row).toMatchObject({ kind: "acadia", service: "Questionnaire", transactionId: "TX0001", amountUsd: 3.79, subject: SUBJECT });
    const actor = { id: helper.id, owner: false };
    await desk.decide(actor, "acadia", row.id, "confirm", "");
    const online = await prisma.survey.findUniqueOrThrow({ where: { id: s.id } });
    expect(online.status).toBe("active");
    expect(online.publicId).toBeTruthy();
    await expect(desk.decide(actor, "acadia", row.id, "confirm", "")).rejects.toMatchObject({ code: "invalid_state" });

    const summary = await desk.consoleSummary(true);
    expect(summary).toMatchObject({ toVerify: 0, revenue: { todayUsd: 3.79, totalUsd: 3.79, todayByAdmin: [{ name: "Aline Test", count: 1, usd: 3.79 }] } });
    expect((await desk.consoleSummary(false)).revenue).toBeNull();
    expect((await prisma.notification.findMany({ where: { userId: student.id } })).map((x) => x.type)).toContain("payment_confirmed");
  });

  it("deux confirmations simultanées : une seule compte", async () => {
    const owner = await user("admin");
    const student = await user();
    await turnOn(owner.id);
    const s = await survey(student.id);
    await declare(student, "QUESTIONNAIRE", `survey:${s.id}`, "TX0002");
    const [row] = await desk.listDesk("a_verifier", "");
    const results = await Promise.allSettled([1, 2, 3].map(() => desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "confirm", "")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.entitlement.count({ where: { userId: student.id, source: "payment" } })).toBe(1);
  });

  it("numéro de transaction : jamais deux fois, y compris avec un stage ; libéré après un refus", async () => {
    const owner = await user("admin");
    const [a, b] = [await user(), await user()];
    await turnOn(owner.id);
    const [sa, sb] = [await survey(a.id), await survey(b.id)];
    await declare(a, "QUESTIONNAIRE", `survey:${sa.id}`, "TX0003");
    await expect(declare(b, "QUESTIONNAIRE", `survey:${sb.id}`, "TX0003")).rejects.toMatchObject({ code: "conflict" });
    // Correction d'une déclaration en attente : la même ligne est modifiée.
    await declare(a, "QUESTIONNAIRE", `survey:${sa.id}`, "TX0004");
    expect(await prisma.payment.count({ where: { userId: a.id } })).toBe(1);

    const [row] = await desk.listDesk("a_verifier", "");
    await desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "reject", "Montant incomplet.");
    const after = await access.getAccess(a, "QUESTIONNAIRE", { kind: "survey", id: sa.id });
    expect(after).toMatchObject({ granted: false, offer: { declaration: { status: "refuse", reason: "Montant incomplet." } } });
    await declare(b, "QUESTIONNAIRE", `survey:${sb.id}`, "TX0004");
    expect((await desk.listDesk("refuse", "")).map((p) => p.status)).toEqual(["refuse"]);

    // Un numéro déjà utilisé pour un stage ne paie pas un questionnaire, et inversement.
    await stage(a.id, { paymentStatus: "a_verifier", payTransactionId: "TX0005", payDeclaredAt: new Date() });
    await expect(declare(a, "QUESTIONNAIRE", `survey:${sa.id}`, "TX0005")).rejects.toMatchObject({ code: "conflict" });
    const stages = await import("@/lib/server/stages/StageService");
    const other = await stage(b.id);
    await expect(stages.declarePayment(b.id, other.id, { options: ["recommandation"], account: MOMO, senderPhone: "+243812345678", transactionId: "TX0004" })).rejects.toThrow(/déjà servi/);
  });

  it("on ne paie ni ne consulte le travail d'un autre, et un administrateur de compte ne confirme pas son propre paiement", async () => {
    const owner = await user("admin");
    const [a, b] = [await user(), await user()];
    await turnOn(owner.id);
    await staff.saveStaff(owner.id, { userId: a.id, displayName: "A", phone: "+243856445612", showAsContact: false, active: true });
    const s = await survey(a.id);
    await expect(access.getAccess(b, "QUESTIONNAIRE", { kind: "survey", id: s.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(declare(b, "QUESTIONNAIRE", `survey:${s.id}`, "TX0005")).rejects.toMatchObject({ code: "forbidden" });
    await declare(a, "QUESTIONNAIRE", `survey:${s.id}`, "TX0005");
    const [row] = await desk.listDesk("a_verifier", "TX0005");
    await expect(desk.decide({ id: a.id, owner: false }, "acadia", row.id, "confirm", "")).rejects.toMatchObject({ code: "forbidden" });
    expect(await access.listContacts()).toEqual([]);
  });

  it("compte gratuit à vie : ouverture et fermeture immédiates, sur tous ses sujets", async () => {
    const owner = await user("admin");
    const partner = await user("student", "MNJ");
    await turnOn(owner.id);
    const s = await survey(partner.id);
    const scope = { kind: "survey" as const, id: s.id };
    expect(await access.hasAccess(partner, "QUESTIONNAIRE", scope)).toBe(false);
    await access.grantFreeAccount(owner.id, partner.id);
    expect([await access.hasAccess(partner, "QUESTIONNAIRE", scope), await access.hasAccess(partner, "INTERPRETATION", scope)]).toEqual([true, true]);
    expect((await access.listFreeAccounts()).map((x) => x.userId)).toEqual([partner.id]);
    await access.revokeFreeAccount(owner.id, partner.id);
    expect(await access.hasAccess(partner, "QUESTIONNAIRE", scope)).toBe(false);
  });

  it("sujet payé verrouillé : changement refusé, corrigé après accord ; questions verrouillées dès la première réponse", async () => {
    const owner = await user("admin");
    const student = await user();
    await turnOn(owner.id);
    const s = await survey(student.id);
    await declare(student, "QUESTIONNAIRE", `survey:${s.id}`, "TX0006");
    const [row] = await desk.listDesk("a_verifier", "");
    await desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "confirm", "");

    const { PATCH } = await import("@/app/api/survey/[id]/route");
    session.user = student;
    const other = "Le crédit bancaire et les PME de Kinshasa";
    expect((await PATCH(json({ title: other }, "PATCH"), ctx(s.id))).status).toBe(409);
    expect((await prisma.survey.findUniqueOrThrow({ where: { id: s.id } })).title).toBe(SUBJECT);

    expect(await access.questionsLocked(student, s.id)).toBe(false);
    await prisma.surveyResponse.create({ data: { surveyId: s.id, status: "completed" } });
    expect(await access.questionsLocked(student, s.id)).toBe(true);

    const corrected = `${SUBJECT} (2020-2025)`;
    await support.createRequest(student.id, { kind: "subject", scope: `survey:${s.id}`, message: "Il manque la période.", proposedSubject: corrected });
    await support.createRequest(student.id, { kind: "questions", scope: `survey:${s.id}`, message: "Une question est mal écrite." });
    for (const r of await support.listRequests("open")) await support.handleRequest(owner.id, r.id, "accept", "");
    expect((await prisma.survey.findUniqueOrThrow({ where: { id: s.id } })).title).toBe(corrected);
    expect(await access.questionsLocked(student, s.id)).toBe(false);
    expect((await support.listMyRequests(student.id)).map((r) => r.status)).toEqual(["accepted", "accepted"]);
  });

  it("interprétation payée : une enquête et un parcours du même sujet, jamais un troisième travail ni un autre sujet", async () => {
    const owner = await user("admin");
    const student = await user();
    await turnOn(owner.id);
    const j = await journey(student.id);
    await declare(student, "INTERPRETATION", `journey:${j.id}`, "TX0007");
    const [row] = await desk.listDesk("a_verifier", "");
    expect(row).toMatchObject({ service: "Interprétation", amountUsd: 14.99 });
    await desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "confirm", "");

    const other = await survey(student.id, "Analyse de la rentabilité financière de la Gécamines");
    await expect(access.linkAccess(student, { kind: "survey", id: other.id })).rejects.toMatchObject({ code: "not_found" });
    const same = await survey(student.id, "Inflation et pouvoir d'achat des ménages de Lubumbashi");
    const offer = await access.getAccess(student, "INTERPRETATION", { kind: "survey", id: same.id });
    expect(offer.offer?.linkable?.scope).toBe(`journey:${j.id}`);
    expect((await access.linkAccess(student, { kind: "survey", id: same.id })).granted).toBe(true);
    const again = await survey(student.id, "Inflation et pouvoir d'achat des ménages de Lubumbashi en 2025");
    await expect(access.linkAccess(student, { kind: "survey", id: again.id })).rejects.toMatchObject({ code: "not_found" });

    // Confirmé par erreur : tout ce que ce paiement ouvrait se referme ; réservé au propriétaire.
    await expect(access.cancelPayment({ id: student.id, owner: false }, row.id, "Erreur de saisie")).rejects.toMatchObject({ code: "forbidden" });
    await access.cancelPayment({ id: owner.id, owner: true }, row.id, "Erreur de saisie");
    expect(await access.hasAccess(student, "INTERPRETATION", { kind: "journey", id: j.id })).toBe(false);
    expect(await access.hasAccess(student, "INTERPRETATION", { kind: "survey", id: same.id })).toBe(false);
    expect((await desk.consoleSummary(true)).revenue?.totalUsd).toBe(0);
  });

  it("créations avec l'IA : 3 offertes, 3 de plus par questionnaire payé", async () => {
    const owner = await user("admin");
    const student = await user();
    await turnOn(owner.id);
    for (let i = 0; i < 3; i++) {
      expect(await access.aiQuotaReached(student)).toBeNull();
      await access.recordAiCreation(student.id);
    }
    const blocked = await access.aiQuotaReached(student);
    expect(blocked?.status).toBe(402);
    const s = await survey(student.id);
    await declare(student, "QUESTIONNAIRE", `survey:${s.id}`, "TX0008");
    const [row] = await desk.listDesk("a_verifier", "");
    await desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "confirm", "");
    expect(await access.aiQuotaReached(student)).toBeNull();
  });

  it("console : un étudiant n'y entre pas, un administrateur de compte ne change ni les prix ni l'équipe", async () => {
    const owner = await user("admin");
    const helper = await user();
    const student = await user();
    await staff.saveStaff(owner.id, { userId: helper.id, displayName: "Aide", phone: "+243856445612", showAsContact: false, active: true });
    const payments = await import("@/app/api/admin/payments/route");
    const settings = await import("@/app/api/admin/billing-settings/route");
    const team = await import("@/app/api/admin/staff/route");
    const free = await import("@/app/api/admin/free-accounts/route");
    const get = () => new Request("http://local/x?status=a_verifier");

    session.user = null;
    expect((await payments.GET(get())).status).toBe(401);
    session.user = student;
    expect((await payments.GET(get())).status).toBe(403);
    session.user = helper;
    expect((await payments.GET(get())).status).toBe(200);
    expect([(await settings.PUT(json({}, "PUT"))).status, (await team.GET()).status, (await free.POST(json({ userId: helper.id }))).status]).toEqual([403, 403, 403]);

    session.user = owner;
    const current = (await (await settings.GET()).json()).settings;
    expect((await settings.PUT(json({ ...current, active: true }, "PUT"))).status).toBe(200);
    // Allumer sans aucun numéro affiché bloquerait les étudiants : refusé.
    await prisma.stageSetting.deleteMany({ where: { key: "momo_accounts" } });
    expect((await settings.PUT(json({ ...current, active: true }, "PUT"))).status).toBe(409);
    // Droits retirés : effet immédiat.
    await staff.removeStaff(owner.id, helper.id);
    session.user = helper;
    expect((await payments.GET(get())).status).toBe(403);
  });

  it("chiffres transmis au Team OS : mêmes recettes que la console, journée de Lubumbashi, sans donnée personnelle", async () => {
    const owner = await user("admin");
    const [a, b] = [await user(), await user()];
    await turnOn(owner.id);
    await prisma.studentProfile.create({ data: { userId: a.id, institution: "UNILU — Université de Lubumbashi" } });
    // 22 h 30 UTC = 0 h 30 le lendemain à Lubumbashi.
    await prisma.user.update({ where: { id: a.id }, data: { createdAt: new Date("2026-12-01T22:30:00Z") } });
    const s = await survey(a.id);
    await declare(a, "QUESTIONNAIRE", `survey:${s.id}`, "TX0100");
    const [row] = await desk.listDesk("a_verifier", "");
    await desk.decide({ id: owner.id, owner: true }, "acadia", row.id, "confirm", "");
    await stage(b.id, { paymentStatus: "paye_momo", packOptions: JSON.stringify(["recommandation"]), paidAt: new Date() });

    const { readAcadiaFacts } = await import("@/lib/server/team/acadiaFacts");
    const facts = await readAcadiaFacts("Africa/Lubumbashi");
    expect(facts.students.find((f) => f.day === "2026-12-02")).toEqual({ day: "2026-12-02", institution: "UNILU — Université de Lubumbashi", count: 1 });
    expect(facts.accounts.reduce((t, f) => t + f.count, 0)).toBe(3);
    expect(facts.students.reduce((t, f) => t + f.count, 0)).toBe(2);
    expect(facts.activated).toEqual([expect.objectContaining({ institution: "UNILU — Université de Lubumbashi", count: 1 })]);
    expect(facts.published.reduce((t, f) => t + f.count, 0)).toBe(1);
    expect(facts.payments).toHaveLength(2);
    const total = Math.round(facts.payments.reduce((t, p) => t + p.usd, 0) * 100) / 100;
    expect(total).toBe((await desk.consoleSummary(true)).revenue?.totalUsd);
    expect(total).toBe(20.79);
    expect(JSON.stringify(facts)).not.toMatch(/@acadia\.test|Grâce/);
  });
});
