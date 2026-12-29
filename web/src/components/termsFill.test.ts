import { describe, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { anyTerms, fillTerms, foundTerms, readWords } from "./termsFill";

type Tier = Schemas["CompanyTermsTier"];
const rate = (salaryFrom: string | null, salaryBelow: string | null, feePercent: string | null, guaranteeDays: number | null, paymentTermsDays: number | null, remarks: string | null = null): Tier =>
  ({ salaryFrom, salaryBelow, feePercent, guaranteeDays, paymentTermsDays, remarks });
const none: Schemas["CompanyTerms"] = { tiers: [], salaryCurrency: "MYR", signedOn: null, notes: null, version: 0, updatedAt: null };
const saved: Schemas["CompanyTerms"] = { ...none, version: 2, tiers: [rate(null, "60000.00", "18.00", 90, 30), rate("60000.00", null, "20.00", 90, 30)], signedOn: "2025-03-01", notes: "Exclusive for sales roles." };
const reading = (over: Partial<Schemas["CompanyTermsReading"]> = {}): Schemas["CompanyTermsReading"] => ({
  id: "trd_1", companyId: "comp_1", status: "done", source: "file", fileName: "TOB.pdf", error: null, tiers: [], salaryCurrency: null,
  signedOn: null, notes: null, checkThese: [], createdAt: "2026-12-22T01:00:00Z", ...over,
});

describe("what Bola read of a client's terms, laid over the form", () => {
  it("fills an empty form, every field read marked and none it did not find", () => {
    const f = fillTerms(reading({ tiers: [rate(null, null, "18", 90, null, "50% on signing")], signedOn: "2026-12-01", notes: "One free replacement." }), none);
    expect(f.rows).toEqual([{ from: "", below: "", fee: "18", guarantee: "3", unit: "months", payment: "", remarks: "50% on signing" }]);
    expect(f.marks).toEqual([{ fee: true, guarantee: true, remarks: true }]);
    expect([f.currency, f.signedOn, f.notes]).toEqual(["MYR", "2026-12-01", "One free replacement."]);
    expect(f.changed).toEqual({ signedOn: { was: null }, notes: { was: null } });
    expect([f.count, f.was]).toEqual([5, []]);
  });

  it("puts the rates read in the place of those saved, and says what they were", () => {
    const f = fillTerms(reading({ tiers: [rate(null, null, "22", 60, 14)] }), saved);
    expect(f.rows).toHaveLength(1);
    expect(f.was).toEqual(["Below RM 60,000: 18%, 3 months guarantee, 30 days to pay", "RM 60,000 and above: 20%, 3 months guarantee, 30 days to pay"]);
  });

  it("keeps what the document does not say, unmarked: a rate's own, or what all the saved rates have", () => {
    const f = fillTerms(reading({ tiers: [rate(null, "60000", "19", null, null), rate("60000", null, "20", null, null), rate("120000", null, "25", null, null)] }), saved);
    expect(f.rows.map((r) => [r.fee, r.guarantee, r.unit, r.payment])).toEqual([["19", "3", "months", "30"], ["20", "3", "months", "30"], ["25", "3", "months", "30"]]);
    expect(f.marks, "20 is 20.00 as saved").toEqual([{ fee: true }, {}, { from: true, fee: true }]);
    expect([f.signedOn, f.notes, f.changed]).toEqual(["2025-03-01", "Exclusive for sales roles.", {}]);
    expect(f.count).toBe(3);
  });

  it("does not guess a guarantee the saved rates differ on", () => {
    const f = fillTerms(reading({ tiers: [rate(null, null, "20", null, null)] }), { ...saved, tiers: [rate(null, "60000", "18", 90, 30), rate("60000", null, "20", 60, 30)] });
    expect(f.rows.map((r) => [r.guarantee, r.payment])).toEqual([["", "30"]]);
  });

  it("adds the notes read under the recruiter's own, never in their place, and once", () => {
    const read = reading({ notes: "Late payment: 1.5% a month." });
    const f = fillTerms(read, saved);
    expect(f.notes).toBe("Exclusive for sales roles.\nLate payment: 1.5% a month.");
    expect(f.changed.notes).toEqual({ was: "Exclusive for sales roles.", added: true });
    expect(fillTerms(read, { ...saved, notes: f.notes }).changed.notes, "read again").toBeUndefined();
    expect(f.readNotes).toBe("Late payment: 1.5% a month.");
  });

  it("says no condition twice when a document is read again, and cuts none in two (1.298.0)", () => {
    const had = { ...saved, notes: "• Exclusive for sales roles.\nTheir HR prefers WhatsApp" };
    const f = fillTerms(reading({ notes: "Exclusive for sales roles\nLate payment: 1.5% a month" }), had);
    expect(f.notes).toBe("• Exclusive for sales roles.\nTheir HR prefers WhatsApp\nLate payment: 1.5% a month");
    expect(f.readNotes, "Bola's alone, to keep in their place").toBe("Exclusive for sales roles\nLate payment: 1.5% a month");
    const full = { ...saved, notes: "x".repeat(1980) };
    const g = fillTerms(reading({ notes: "A line with no room for it\nExpires in 2027" }), full);
    expect(g.notes).toBe(`${full.notes}\nExpires in 2027`);
    expect(g.changed.notes).toEqual({ was: full.notes, added: true, left: 1 });
    expect(fillTerms(reading({ notes: "y".repeat(1999) }), saved).changed.notes, "told, though nothing of it fits").toEqual({ was: saved.notes, added: true, left: 1 });
  });

  it("finds nothing new in terms that are saved already", () => {
    const f = fillTerms(reading({ tiers: [rate(null, "60000", "18", 90, 30), rate("60000", null, "20", 90, 30)], salaryCurrency: "MYR", signedOn: "2025-03-01" }), saved);
    expect([f.count, f.was, f.changed]).toEqual([0, [], {}]);
  });

  it("counts a rate that is gone though nothing else changed", () => {
    const f = fillTerms(reading({ tiers: [rate(null, "60000", "18", 90, 30)] }), saved);
    expect(f.count).toBe(1);
    expect(f.was).toHaveLength(2);
  });

  it("leaves the saved rates alone when only a date or notes were read", () => {
    const f = fillTerms(reading({ signedOn: "2026-12-01" }), saved);
    expect(f.rows).toHaveLength(2);
    expect([f.was, f.marks, f.count]).toEqual([[], [], 1]);
    expect(f.changed.signedOn?.was).toBeTruthy();
  });

  it("marks another currency, with the one before", () => {
    const f = fillTerms(reading({ salaryCurrency: "SGD", tiers: [rate(null, null, "20", 90, 30)] }), saved);
    expect([f.currency, f.changed.currency]).toEqual(["SGD", { was: "MYR" }]);
    expect(f.was[0], "the old rates in their own currency").toContain("RM");
  });
});

describe("what Bola says it read of terms", () => {
  it("counts the rates, and lists each", () => {
    const r = reading({ tiers: [rate(null, "60000", "18", 90, 30), rate("60000", null, null, null, null)], notes: "Exclusive.\nOne replacement." });
    expect(foundTerms(r, "Northwind")).toBe("Found 2 rates for Northwind");
    expect(readWords(r)).toEqual(["Below RM 60,000: 18%, 3 months guarantee, 30 days to pay", "RM 60,000 and above: nothing set", "Exclusive.", "One replacement."]);
  });
  it("says when there is no rate, or nothing at all", () => {
    expect(foundTerms(reading({ notes: "Exclusive." }), "Northwind")).toBe("Found no rates for Northwind, only its conditions");
    expect(foundTerms(reading(), "Northwind")).toBe("Found no terms of business for Northwind");
    expect([anyTerms(reading()), anyTerms(reading({ signedOn: "2026-12-01" }))]).toEqual([false, true]);
  });
});
