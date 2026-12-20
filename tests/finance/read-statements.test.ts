import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { aiReadingSchema, buildProposal, mergeSources, READING_LIMITS, sourceFromReading, withReadingChecks, type AiReading } from "@/lib/core/finance";

const state = vi.hoisted(() => ({ user: null as { id: string; role: string } | null, used: 0, audits: [] as Array<{ action: string; metadata?: unknown }>, calls: [] as Array<Record<string, unknown>>, answer: (() => ({})) as (n: number) => unknown }));
vi.mock("@/lib/supervision/apiAuth", () => ({ getSessionUser: async () => state.user, unauthorized: () => Response.json({ error: "Non authentifié" }, { status: 401 }) }));
vi.mock("@/lib/server/db/prisma", () => ({ prisma: { auditLog: { count: async () => state.used } } }));
vi.mock("@/lib/server/audit/AuditLog", () => ({ logAudit: async (x: { action: string }) => void state.audits.push(x) }));
vi.mock("@/lib/ai/openai/trackedResponses", () => ({
  createTrackedResponse: async (params: Record<string, unknown>) => {
    state.calls.push(params);
    return { output_text: JSON.stringify(state.answer(state.calls.length)) };
  },
}));

const line = (section: AiReading["lines"][number]["section"], code: string | null, label: string, text: string, sure = true, column = "c1", page = 1): AiReading["lines"][number] => ({ page, section, code, label, amounts: [{ column, text, sure }] });
const reading = (lines: AiReading["lines"], patch: Partial<AiReading> = {}): AiReading => ({ columns: [{ id: "c1", title: "31/12/2023", year: 2023 }], unit: "milliers", currency: "CDF", company: "Ets Test", lines, ...patch });
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe("lecture d'un document par l'IA : conversion et contrôles", () => {
  it("montants convertis par ACADIA ; chiffre incertain ou illisible signalé, jamais complété", () => {
    const p = buildProposal(sourceFromReading(reading([line("actif", "AK", "Bâtiments", "600 000"), line("actif", "BB", "Stocks et encours", "250 000", false), line("actif", "BS", "Banques, caisse", "15O OOO"), line("actif", "BI", "Clients", "1.234"), line("actif", null, "Régie d'avances", "5 000")])));
    expect(Object.fromEntries(Object.entries(p.values["2023"]).map(([k, v]) => [k, v.value]))).toEqual({ AK: 600000, BB: 250000, BI: 1234 });
    expect(p.doubts.map((d) => d.code).sort()).toEqual(["BB", "BI"]);
    expect(p.notes.join(" ")).toContain("« 15O OOO » n'est pas un montant lisible");
    expect(p.unknown.map((u) => u.label)).toEqual(["Régie d'avances"]);
    expect(p).toMatchObject({ unit: 1000, currency: "CDF", company: "Ets Test" });
  });

  it("un total qui ne tombe pas juste fait relire les postes concernés", () => {
    const lines = [line("actif", "BB", "Stocks et encours", "250"), line("actif", "BA", "Actif circulant HAO", "50"), line("actif", "BK", "Total actif circulant", "800")];
    const bad = withReadingChecks(buildProposal(sourceFromReading(reading(lines))));
    expect(bad.doubts).toHaveLength(1);
    expect(bad.doubts[0]).toMatchObject({ code: "BK", value: 800 });
    expect(bad.doubts[0].message).toContain("Stocks et encours (BB, lu 250)");
    const good = withReadingChecks(buildProposal(sourceFromReading(reading([...lines.slice(0, 2), line("actif", "BK", "Total actif circulant", "300")]))));
    expect(good.doubts).toEqual([]);
  });

  it("plusieurs photos : exercices réunis, « N » rattaché à l'année lue ailleurs, unités contradictoires laissées au choix", () => {
    const a = sourceFromReading(reading([line("actif", "BB", "Stocks et encours", "250")]), 1);
    const b = sourceFromReading(reading([line("cr", "TA", "Ventes de marchandises", "900", true, "x"), line("cr", "TA", "Ventes de marchandises", "700", true, "y")], { columns: [{ id: "x", title: "Exercice N", year: null }, { id: "y", title: "Exercice N-1", year: null }], unit: "millions" }), 2);
    const merged = mergeSources([a, b]);
    expect(merged.columns.map((c) => [c.key, c.year])).toEqual([["2023", 2023], ["2022", 2022]]);
    expect(merged.unit).toBeNull();
    expect(merged.notes.join(" ")).toContain("compris comme 2023");
    const p = buildProposal(merged);
    expect(p.values["2023"].TA).toEqual({ value: 900, where: "page 2" });
    expect(p.values["2022"].TA.value).toBe(700);
  });

  it("réponse hors format refusée", () => {
    expect(aiReadingSchema.safeParse({ ...reading([]), unit: "dizaines" }).success).toBe(false);
    expect(aiReadingSchema.safeParse({ ...reading([]), lines: [{ label: "x" }] }).success).toBe(false);
  });
});

describe("route de lecture", () => {
  const post = async (bytes: Uint8Array | null, name = "x.pdf", page?: number) => {
    const { POST } = await import("@/app/api/finance/read-statements/route");
    const form = new FormData();
    if (bytes) form.set("file", new File([bytes as BlobPart], name));
    if (page) form.set("page", String(page));
    return POST(new Request("http://local/x", { method: "POST", body: form }));
  };
  beforeEach(() => {
    Object.assign(state, { user: { id: "u1", role: "student" }, used: 0, audits: [], calls: [], answer: () => reading([line("actif", "BB", "Stocks et encours", "250")]) });
  });
  afterEach(() => {
    delete process.env.FINANCE_AI_PROVIDER;
    delete process.env.VERCEL;
  });

  it("refuse sans compte, sans fichier, un autre format, et au-delà de la limite du jour (aucun appel à l'IA)", async () => {
    state.user = null;
    expect((await post(PDF)).status).toBe(401);
    state.user = { id: "u1", role: "student" };
    expect((await post(null)).status).toBe(400);
    // Le type réel compte, pas l'extension.
    expect((await post(new TextEncoder().encode("<html>faux pdf</html>"), "etats.pdf")).status).toBe(415);
    expect((await post(new Uint8Array(READING_LIMITS.maxBytes + 1).fill(1))).status).toBe(413);
    const long = new TextEncoder().encode(`%PDF-1.4 ${"/Type /Page ".repeat(READING_LIMITS.maxPdfPages + 1)}`);
    expect((await post(long)).status).toBe(413);
    state.used = READING_LIMITS.readingsPerDay;
    expect((await post(PDF)).status).toBe(429);
    expect(state.calls).toHaveLength(0);
  });

  it("PDF : un état par appel, requête non conservée ; un état manqué est signalé sans perdre les autres", async () => {
    state.answer = (n) => {
      if (n === 3) throw new Error("délai dépassé");
      return reading(n === 1 ? [line("actif", "BB", "Stocks et encours", "250")] : [line("cr", "TA", "Ventes de marchandises", "900")]);
    };
    const res = await post(PDF);
    expect(res.status).toBe(200);
    const { source } = await res.json();
    expect(source.lines).toHaveLength(2);
    expect(source.notes.join(" ")).toContain("Le tableau des flux de trésorerie n'a pas pu être lu");
    expect(state.calls.every((c) => c.store === false)).toBe(true);
    expect(state.audits).toEqual([{ actorId: "u1", action: "FINANCE_STATEMENT_READ", entityType: "FinanceStatement", metadata: { kind: "pdf", bytes: PDF.length } }]);
  });

  it("photo : un seul appel, page indiquée ; document sans états → message clair ; panne → 502", async () => {
    const ok = await post(JPEG, "photo.jpg", 3);
    expect((await ok.json()).source.lines[0].where).toBe("page 3");
    expect(state.calls).toHaveLength(1);
    state.answer = () => reading([]);
    expect((await post(JPEG)).status).toBe(422);
    state.answer = () => {
      throw new Error("429 no credits");
    };
    const down = await post(JPEG);
    expect(down.status).toBe(502);
    expect((await down.json()).error).toContain("modèle Excel");
  });

  it("mode simulé : utilisable en local, refusé en production", async () => {
    process.env.FINANCE_AI_PROVIDER = "fixture";
    const res = await post(PDF);
    expect(res.status).toBe(200);
    expect(state.calls).toHaveLength(0);
    const p = withReadingChecks(buildProposal((await res.json()).source));
    expect(p.values["2023"].RA.value).toBe(600000);
    // Le montant incertain, et le résultat qui ne correspond pas aux charges lues.
    expect(p.doubts.map((d) => d.code)).toEqual(expect.arrayContaining(["BB", "XI"]));
    process.env.VERCEL = "1";
    expect((await post(PDF)).status).toBe(502);
  });
});
