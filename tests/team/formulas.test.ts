import { describe, expect, it } from "vitest";

import {
  counterStatus,
  executionRate,
  formatNumber,
  formatPercent,
  goalHealth,
  goalProgress,
  missionProgress,
  outcomeRate,
  outputRate,
  safeRate,
  scoreBand,
  scorecard,
  variance,
} from "@/lib/team/formulas";

describe("taux (execution / output / outcome)", () => {
  it("calcule les pourcentages arrondis", () => {
    expect(executionRate(9, 10)).toBe(90);
    expect(outputRate(2, 3)).toBe(67);
    expect(outcomeRate(1, 3)).toBe(33);
  });

  it("renvoie null (jamais NaN/Infinity) quand le dénominateur est nul ou invalide", () => {
    expect(executionRate(0, 0)).toBeNull();
    expect(outputRate(5, 0)).toBeNull();
    expect(outcomeRate(1, -2)).toBeNull();
    expect(safeRate(Number.NaN, 10)).toBeNull();
    expect(safeRate(1, Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatPercent(executionRate(0, 0))).toBe("—");
  });

  it("borne le résultat entre 0 et 100", () => {
    expect(safeRate(15, 10)).toBe(100);
    expect(safeRate(-3, 10)).toBe(0);
  });
});

describe("scoreBand", () => {
  it("applique les seuils GREEN ≥ 90, YELLOW 75–89, RED < 75", () => {
    expect(scoreBand(90)).toBe("GREEN");
    expect(scoreBand(100)).toBe("GREEN");
    expect(scoreBand(89)).toBe("YELLOW");
    expect(scoreBand(75)).toBe("YELLOW");
    expect(scoreBand(74)).toBe("RED");
    expect(scoreBand(null)).toBe("NONE");
  });
});

describe("scorecard", () => {
  it("produit les trois lignes avec leurs bandes", () => {
    const card = scorecard({
      required: 25,
      requiredCompleted: 23,
      expectedOutputs: 8,
      outputsAchieved: 7,
      expectedOutcomes: 4,
      outcomesAchieved: 3,
    });
    expect(card.execution).toMatchObject({ rate: 92, band: "GREEN" });
    expect(card.output).toMatchObject({ rate: 88, band: "YELLOW" });
    expect(card.outcome).toMatchObject({ rate: 75, band: "YELLOW" });
  });

  it("reste défini sans aucune donnée", () => {
    const card = scorecard({
      required: 0,
      requiredCompleted: 0,
      expectedOutputs: 0,
      outputsAchieved: 0,
      expectedOutcomes: 0,
      outcomesAchieved: 0,
    });
    expect(card.execution.rate).toBeNull();
    expect(card.output.band).toBe("NONE");
  });
});

describe("objectifs", () => {
  it("calcule la progression AT_LEAST", () => {
    expect(goalProgress(420, 1000)).toBe(42);
    expect(goalProgress(1200, 1000)).toBe(100);
    expect(goalProgress(0, 0)).toBeNull();
    expect(goalProgress(Number.NaN, 10)).toBeNull();
  });

  it("calcule la progression AT_MOST (0 incident toléré)", () => {
    expect(goalProgress(0, 0, "AT_MOST")).toBe(100);
    expect(goalProgress(1, 0, "AT_MOST")).toBe(0);
  });

  it("évalue la santé par rapport au rythme linéaire", () => {
    expect(goalHealth({ progress: 50, elapsed: 0.5 })).toBe("ON_TRACK");
    expect(goalHealth({ progress: 40, elapsed: 0.5 })).toBe("AT_RISK");
    expect(goalHealth({ progress: 20, elapsed: 0.5 })).toBe("OFF_TRACK");
    expect(goalHealth({ progress: 0, elapsed: 0.05 })).toBe("ON_TRACK");
    expect(goalHealth({ progress: 100, elapsed: 0.3 })).toBe("DONE");
    expect(goalHealth({ progress: null, elapsed: 0.5 })).toBe("NONE");
    expect(goalHealth({ progress: 10, elapsed: 0.5, status: "COMPLETED" })).toBe("DONE");
    expect(goalHealth({ progress: 0, elapsed: 0.5, direction: "AT_MOST" })).toBe("OFF_TRACK");
    expect(goalHealth({ progress: 100, elapsed: 0.5, direction: "AT_MOST" })).toBe("ON_TRACK");
    expect(goalHealth({ progress: 50, elapsed: Number.NaN })).toBe("ON_TRACK");
  });

  it("calcule l'écart cible / réalisé", () => {
    expect(variance(50, 42)).toBe(-8);
    expect(variance(Number.NaN, 4)).toBe(0);
  });
});

describe("affichage monétaire", () => {
  it("affiche les montants au centime près, sans erreur flottante visible", () => {
    const narrow = (text: string) => text.replace(/\s/g, " ");
    expect(narrow(formatNumber(12.35, "USD"))).toBe("12,35 $");
    expect(narrow(formatNumber(0.1 + 0.2, "USD"))).toBe("0,3 $");
    expect(narrow(formatNumber(20000, "USD"))).toBe("20 000 $");
    expect(narrow(formatNumber(99.94, "%"))).toBe("99,9 %");
  });
});

describe("statuts de tâches compteurs", () => {
  it("passe de TODO à IN_PROGRESS puis COMPLETED", () => {
    expect(counterStatus(0, 10, "TODO")).toBe("TODO");
    expect(counterStatus(3, 10, "TODO")).toBe("IN_PROGRESS");
    expect(counterStatus(10, 10, "IN_PROGRESS")).toBe("COMPLETED");
    expect(counterStatus(12, 10, "IN_PROGRESS")).toBe("COMPLETED");
    expect(counterStatus(9, 10, "COMPLETED")).toBe("IN_PROGRESS");
  });

  it("conserve BLOCKED et CANCELLED", () => {
    expect(counterStatus(10, 10, "BLOCKED")).toBe("BLOCKED");
    expect(counterStatus(10, 10, "CANCELLED")).toBe("CANCELLED");
  });
});

describe("progression de mission", () => {
  it("utilise la valeur cible si elle existe", () => {
    expect(missionProgress({ targetValue: 100, currentValue: 42, tasksTotal: 10, tasksCompleted: 10 })).toBe(42);
  });
  it("utilise les tâches sinon, et null sans tâche", () => {
    expect(missionProgress({ targetValue: null, currentValue: 0, tasksTotal: 4, tasksCompleted: 1 })).toBe(25);
    expect(missionProgress({ targetValue: null, currentValue: 0, tasksTotal: 0, tasksCompleted: 0 })).toBeNull();
    expect(missionProgress({ targetValue: 0, currentValue: 5, tasksTotal: 0, tasksCompleted: 0 })).toBeNull();
  });
  it("vaut 100 pour une mission terminée", () => {
    expect(missionProgress({ targetValue: 100, currentValue: 42, tasksTotal: 0, tasksCompleted: 0, status: "COMPLETED" })).toBe(100);
  });
});
