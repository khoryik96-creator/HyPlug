import { describe, expect, it } from "vitest";

import { payLine, shortRange, statusFor } from "./candidateLook";

describe("a status and how long it has been so", () => {
  const now = new Date(2026, 11, 27, 9);
  const at = (daysAgo: number) => new Date(2026, 11, 27 - daysAgo, 23).toISOString();
  it("counts days, then weeks, months and years", () => {
    expect([0, 1, 6, 13, 14, 59, 60, 400, 729, 800].map((d) => statusFor("looking", at(d), now))).toEqual([
      "Looking out since today", "Looking out for 1 day", "Looking out for 6 days", "Looking out for 13 days", "Looking out for 2 weeks", "Looking out for 8 weeks",
      "Looking out for 1 month", "Looking out for 13 months", "Looking out for 23 months", "Looking out for 2 years",
    ]);
  });
  it("placed is something that happened; a status without a day has none said", () => {
    expect(statusFor("placed", at(21), now)).toBe("Placed 3 weeks ago");
    expect(statusFor("passive", null, now)).toBe("Passive");
    expect(statusFor(null, at(3), now)).toBe("Status not set");
  });
});

describe("what someone wants, where there is little room", () => {
  const range = (min: string, max: string | null = null, currency = "MYR", period: "month" | "year" | "hour" = "month") => shortRange({ min, max, currency, period });
  it("is in thousands, a month unless said", () => {
    expect([range("7800"), range("7000", "8500"), range("10000.00", "10000"), range("90000", null, "USD", "year"), range("950"), range("12.5", null, "SGD", "hour")])
      .toEqual(["RM 7.8k", "RM 7k–8.5k", "RM 10k", "USD 90k / year", "RM 950", "SGD 12.50 / hour"]);
  });
});

describe("what someone earns and wants, in one line of a list", () => {
  const month = (amount: string, currency = "MYR") => ({ amount, currency, period: "month" as const });
  const wants = (min: string, max?: string, currency = "MYR") => ({ min, ...(max ? { max } : {}), currency, period: "month" as const });
  it("says both and the raise, or which of the two was not asked", () => {
    expect(payLine({ currentSalary: month("6500"), expectedSalary: wants("7800") })).toEqual({ pay: "RM 6,500 to 7,800", note: "+20% on current" });
    expect(payLine({ currentSalary: month("8500"), expectedSalary: wants("10000", "12000") })?.pay).toBe("RM 8,500 to 10,000 – 12,000");
    expect(payLine({ currentSalary: month("9500"), expectedSalary: null })).toEqual({ pay: "RM 9,500", note: "Expected pay not asked" });
    expect(payLine({ currentSalary: null, expectedSalary: wants("7000") })).toEqual({ pay: "Wants RM 7,000", note: "Current pay not asked" });
    expect(payLine({ currentSalary: null, expectedSalary: null })).toBeNull();
  });
  it("says the currency and the period of each when they differ, and no raise", () => {
    expect(payLine({ currentSalary: month("5000", "SGD"), expectedSalary: wants("15000") })).toEqual({ pay: "SGD 5,000 to RM 15,000", note: "" });
    expect(payLine({ currentSalary: { amount: "90000", currency: "MYR", period: "year" }, expectedSalary: wants("9000") })?.pay).toBe("RM 90,000 / year to RM 9,000");
  });
});
