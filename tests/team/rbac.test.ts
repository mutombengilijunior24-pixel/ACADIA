import { describe, expect, it } from "vitest";

import {
  canAccessCeoDashboard,
  canAssignRole,
  canConfigure,
  canCreateMission,
  canEditMission,
  canManageWorkOf,
  canRecordKpi,
  canResolveBlocker,
  canSeeGoal,
  canSeeMember,
  canSeeMission,
  canValidateEvidence,
  canWriteGoal,
  canWriteReview,
  type Actor,
} from "@/lib/team/rbac";

const actor = (id: string, role: Actor["role"], teamIds: string[] = [], leadTeamIds: string[] = []): Actor => ({
  id,
  role,
  teamIds: [...new Set([...teamIds, ...leadTeamIds])],
  leadTeamIds,
});

const ceo = actor("ceo", "CEO");
const hr = actor("hr", "HR");
const cto = actor("cto", "CTO", ["tech"]);
const manager = actor("mgr", "MANAGER", [], ["sales"]);
const memberA = actor("a", "BUSINESS_DEVELOPMENT", ["sales"]);
const memberB = actor("b", "BRAND_CREATOR", ["brand"]);
const refA = { id: "a", teamIds: ["sales"] };
const refB = { id: "b", teamIds: ["brand"] };

describe("personnes", () => {
  it("un membre ne voit que lui-même", () => {
    expect(canSeeMember(memberA, refA)).toBe(true);
    expect(canSeeMember(memberA, refB)).toBe(false);
  });
  it("un manager ne voit que ses équipes", () => {
    expect(canSeeMember(manager, refA)).toBe(true);
    expect(canSeeMember(manager, refB)).toBe(false);
    expect(canManageWorkOf(manager, refA)).toBe(true);
    expect(canManageWorkOf(manager, refB)).toBe(false);
  });
  it("le CEO voit et pilote tout le monde", () => {
    expect(canSeeMember(ceo, refB)).toBe(true);
    expect(canManageWorkOf(ceo, refB)).toBe(true);
  });
  it("HR voit les personnes mais ne pilote pas leur travail et n'obtient pas les droits CEO", () => {
    expect(canSeeMember(hr, refA)).toBe(true);
    expect(canManageWorkOf(hr, refA)).toBe(false);
    expect(canAccessCeoDashboard(hr)).toBe(false);
    expect(canConfigure(hr)).toBe(false);
    expect(canAssignRole(hr, "CEO", "MEMBER")).toBe(false);
    expect(canAssignRole(hr, "MEMBER", "CEO")).toBe(false);
    expect(canAssignRole(hr, "CTO", "MEMBER")).toBe(true);
    expect(canAssignRole(memberA, "MEMBER", "MEMBER")).toBe(false);
  });
});

describe("objectifs", () => {
  const company = { scope: "COMPANY" as const, teamId: null, role: null, owner: null };
  it("tout le monde voit les objectifs d'entreprise, seul le CEO les modifie", () => {
    expect(canSeeGoal(memberA, company)).toBe(true);
    expect(canWriteGoal(memberA, company)).toBe(false);
    expect(canWriteGoal(manager, company)).toBe(false);
    expect(canWriteGoal(hr, company)).toBe(false);
    expect(canWriteGoal(ceo, company)).toBe(true);
  });
  it("les objectifs individuels sont privés", () => {
    const goalOfB = { scope: "INDIVIDUAL" as const, teamId: null, role: null, owner: refB };
    expect(canSeeGoal(memberA, goalOfB)).toBe(false);
    expect(canSeeGoal(memberB, goalOfB)).toBe(true);
    expect(canWriteGoal(memberB, goalOfB)).toBe(true);
    expect(canWriteGoal(manager, goalOfB)).toBe(false);
  });
  it("un objectif d'équipe est modifiable par son lead seulement", () => {
    const sales = { scope: "TEAM" as const, teamId: "sales", role: null, owner: null };
    expect(canWriteGoal(manager, sales)).toBe(true);
    expect(canWriteGoal(memberA, sales)).toBe(false);
    expect(canSeeGoal(memberA, sales)).toBe(true);
    expect(canSeeGoal(memberB, sales)).toBe(false);
  });
});

describe("missions", () => {
  const mission = { ownerId: "a", memberIds: ["x"], participantTeamIds: ["sales"] };
  it("visibilité limitée aux participants, à leurs managers, au CEO et au CTO", () => {
    expect(canSeeMission(memberA, mission)).toBe(true);
    expect(canSeeMission(memberB, mission)).toBe(false);
    expect(canSeeMission(manager, mission)).toBe(true);
    expect(canSeeMission(cto, mission)).toBe(true);
    expect(canSeeMission(hr, mission)).toBe(false);
  });
  it("seuls le CEO et le responsable modifient, seuls CEO et managers créent", () => {
    expect(canEditMission(memberA, mission)).toBe(true);
    expect(canEditMission(manager, mission)).toBe(false);
    expect(canCreateMission(memberA)).toBe(false);
    expect(canCreateMission(manager)).toBe(true);
  });
});

describe("preuves, blocages, KPI, revues", () => {
  it("personne ne valide sa propre preuve ; un membre ne valide pas celle d'un autre", () => {
    expect(canValidateEvidence(memberA, { addedById: "b" }, refB)).toBe(false);
    expect(canValidateEvidence(manager, { addedById: "a" }, refA)).toBe(true);
    expect(canValidateEvidence(ceo, { addedById: "ceo" }, refA)).toBe(false);
  });
  it("le responsable désigné peut résoudre un blocage", () => {
    const blocker = { reporter: refB, responsibleId: "a" };
    expect(canResolveBlocker(memberA, blocker)).toBe(true);
    expect(canResolveBlocker(manager, blocker)).toBe(false);
  });
  it("la saisie KPI suit la catégorie", () => {
    expect(canRecordKpi(cto, "PRODUCT")).toBe(true);
    expect(canRecordKpi(cto, "BUSINESS")).toBe(false);
    expect(canRecordKpi(memberB, "MARKETING")).toBe(true);
    expect(canRecordKpi(hr, "BUSINESS")).toBe(false);
    expect(canRecordKpi(ceo, "BUSINESS")).toBe(true);
  });
  it("seul le CEO soumet la revue entreprise", () => {
    expect(canWriteReview(ceo, { kind: "company" })).toBe(true);
    expect(canWriteReview(manager, { kind: "company" })).toBe(false);
    expect(canWriteReview(manager, { kind: "team", teamId: "sales" })).toBe(true);
    expect(canWriteReview(memberA, { kind: "member", memberId: "b" })).toBe(false);
  });
});
