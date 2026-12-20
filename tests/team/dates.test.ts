import { describe, expect, it } from "vitest";

import {
  addDays,
  dayKey,
  elapsedFraction,
  isDayKey,
  isValidTimezone,
  isoWeekKey,
  monthKeyRange,
  periodDueAt,
  quarterRange,
  recurrencePeriod,
  weekKeyRange,
  weekRange,
  zonedStartOfDay,
} from "@/lib/team/dates";

describe("jour d'organisation (fuseau horaire)", () => {
  it("utilise le fuseau de l'organisation et non UTC", () => {
    // 22h30 UTC le 6 = 00h30 le 7 à Lubumbashi (UTC+2).
    const instant = new Date("2026-10-06T22:30:00Z");
    expect(dayKey(instant, "Africa/Lubumbashi")).toBe("2026-10-07");
    expect(dayKey(instant, "UTC")).toBe("2026-10-06");
  });

  it("calcule le minuit local en UTC", () => {
    expect(zonedStartOfDay("2026-10-07", "Africa/Lubumbashi").toISOString()).toBe("2026-10-06T22:00:00.000Z");
    expect(zonedStartOfDay("2026-10-07", "UTC").toISOString()).toBe("2026-10-07T00:00:00.000Z");
  });

  it("gère les changements d'heure (Europe/Paris)", () => {
    // 29 mars 2026 : passage à l'heure d'été ; minuit est encore en UTC+1.
    expect(zonedStartOfDay("2026-03-29", "Europe/Paris").toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(zonedStartOfDay("2026-03-30", "Europe/Paris").toISOString()).toBe("2026-03-29T22:00:00.000Z");
  });

  it("valide les fuseaux et les clés de jour", () => {
    expect(isValidTimezone("Africa/Lubumbashi")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    expect(isDayKey("2026-02-29")).toBe(false);
    expect(isDayKey("2028-02-29")).toBe(true);
    expect(isDayKey("2026-13-01")).toBe(false);
  });
});

describe("semaines ISO", () => {
  it("calcule la semaine ISO, y compris aux changements d'année", () => {
    expect(isoWeekKey("2026-10-07")).toBe("2026-W41");
    expect(isoWeekKey("2026-12-31")).toBe("2026-W53");
    expect(isoWeekKey("2027-01-03")).toBe("2026-W53");
    expect(isoWeekKey("2027-01-04")).toBe("2027-W01");
    expect(isoWeekKey("2024-12-30")).toBe("2025-W01");
  });

  it("donne les plages lundi → dimanche", () => {
    expect(weekRange("2026-10-07")).toEqual({ start: "2026-10-05", end: "2026-10-11" });
    expect(weekKeyRange("2026-W41")).toEqual({ start: "2026-10-05", end: "2026-10-11" });
    expect(weekKeyRange("2027-W01")).toEqual({ start: "2027-01-04", end: "2027-01-10" });
  });
});

describe("mois, trimestres, périodes de récurrence", () => {
  it("calcule les plages de mois et de trimestres", () => {
    expect(monthKeyRange("2027-02")).toEqual({ start: "2027-02-01", end: "2027-02-28" });
    expect(monthKeyRange("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(quarterRange("2026-11-15")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
  });

  it("calcule la clé de période et l'échéance par récurrence", () => {
    expect(recurrencePeriod("DAILY", "2026-10-07").periodKey).toBe("2026-10-07");
    expect(recurrencePeriod("WEEKLY", "2026-10-07").periodKey).toBe("2026-W41");
    expect(recurrencePeriod("MONTHLY", "2026-10-07").periodKey).toBe("2026-10");
    const daily = recurrencePeriod("DAILY", "2026-10-07");
    expect(periodDueAt(daily.range, "Africa/Lubumbashi").toISOString()).toBe("2026-10-07T22:00:00.000Z");
  });

  it("calcule la fraction écoulée d'une période", () => {
    expect(elapsedFraction({ start: "2026-10-01", end: "2026-10-10" }, "2026-10-05")).toBeCloseTo(0.5);
    expect(elapsedFraction({ start: "2026-10-01", end: "2026-10-10" }, "2026-09-01")).toBe(0);
    expect(elapsedFraction({ start: "2026-10-01", end: "2026-10-10" }, "2027-01-01")).toBe(1);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
