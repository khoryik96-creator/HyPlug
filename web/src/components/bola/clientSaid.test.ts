import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { benefits, clientele, LONG_BENEFITS, NO_BENEFITS, NO_TERMS, shows, terms, TWO_RATES } from "./clientFixtures";
import { benefitsLines, clientAloud, clientPoints, conditionLines, rateLines } from "./clientSaid";

afterEach(() => { vi.restoreAllMocks(); });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("a client's terms and benefits in words (1.299.0)", () => {
  it("say one rate a point for each part of it, and several a line each by salary", () => {
    expect(rateLines(terms())).toEqual(["Fee: 20%", "Guarantee: 3 months", "Payment terms: 30 days"]);
    expect(rateLines(terms({ tiers: [{ salaryFrom: "96000", salaryBelow: null, feePercent: "22.5", guaranteeDays: null, paymentTermsDays: null, remarks: "Permanent roles only" }], salaryCurrency: "SGD" })))
      .toEqual(["Fee: 22.5%", "Annual salary: SGD 96,000 and above", "Remarks: Permanent roles only"]);
    expect(rateLines(TWO_RATES)).toEqual([
      "Below RM 120,000: fee 18%, guarantee 2 months, payment terms 14 days", "RM 120,000 and above: fee 25%, guarantee 3 months, payment terms 30 days (Half on signing)",
    ]);
    const blank = { salaryFrom: null, salaryBelow: "60000", feePercent: null, guaranteeDays: null, paymentTermsDays: null, remarks: null };
    expect(rateLines(terms({ tiers: [blank, ...TWO_RATES.tiers.slice(1)] }))[0]).toBe("Below RM 60,000: no rate yet");
    expect(rateLines(NO_TERMS)).toEqual([]);
    expect(conditionLines(terms({ notes: "Fees are due within 30 days of the invoice.\nLate payment: 1.5% a month\nOne free replacement;" })))
      .toEqual(["Payment: Fees are due within 30 days of the invoice. Late payment: 1.5% a month", "Replacement or refund: One free replacement"]);
  });

  it("say each benefit with what every grade gets, grades alike together, and the steps with yes, no or not known", () => {
    expect(benefitsLines(benefits())).toEqual([
      "Annual leave: Executive: 16 days; Manager: 20 days. Carried forward: up to 5 days", "Dental & optical: RM 600 a year", "Reference check: yes (Two, one a superior)",
    ]);
    expect(benefitsLines(benefits(), ["dental_optical", "fixed_bonus"]), "asked for, and saved").toEqual(["Dental & optical: RM 600 a year"]);
    const long = "Outpatient at the panel clinics, RM 1,500 a year", alike = [{ grade: "E1", value: long }, { grade: "E2", value: long }, { grade: "E3", value: "By contract" }];
    expect(benefitsLines(benefits({ benefits: [{ key: "medical", label: "Medical", value: null, remarks: "Starts after 3 months", byGrade: alike }], preOffer: [
      { key: "a", label: "Payslips", applies: false, remarks: null }, { key: "b", label: "NRIC", applies: null, remarks: "Ask the client" }] })))
      .toEqual([`Medical (E1, E2): ${long}`, "Medical (E3): By contract", "Medical: Starts after 3 months", "Payslips: no", "NRIC: not known (Ask the client)"]);
  });

  it("cut a very long text at a word and say where the rest is", () => {
    const value = Array.from({ length: 60 }, (_, i) => `Leave ${String(i)}: 5 days`).join("\n");
    const [line] = benefitsLines(benefits({ benefits: [{ key: "other_leave", label: "Other leave", value, remarks: null }], preOffer: [] }));
    expect(line).toMatch(/^Other leave: Leave 0: 5 days; Leave 1: 5 days; .*… \(the rest is in HyPlug\)$/);
    expect(line?.length).toBeLessThan(660);
    const [whole] = benefitsLines(benefits({ benefits: [{ key: "x", label: "X", value: "x".repeat(700), remarks: null }], preOffer: [] }));
    expect(whole, "one long word is cut too").toBe(`X: ${"x".repeat(600)}… (the rest is in HyPlug)`);
  });
});

describe("in the companion's chat, which draws no cards", () => {
  it("are points under the answer, each client's under its name where there are several", async () => {
    clientele({ comp_1: { terms: terms(), benefits: benefits() }, comp_2: { terms: TWO_RATES } });
    expect(await clientPoints(client(), [shows("client_terms", "comp_1", "Northwind")])).toBe("\n\n- Fee: 20%\n- Guarantee: 3 months\n- Payment terms: 30 days");
    expect(await clientPoints(client(), [shows("client_benefits", "comp_1", "Northwind", ["dental_optical"]), shows("client_terms", "comp_2", "Bluewater")])).toBe(
      "\n\n**Northwind**\n- Dental & optical: RM 600 a year\n\n**Bluewater**\n- Below RM 120,000: fee 18%, guarantee 2 months, payment terms 14 days\n- RM 120,000 and above: fee 25%, guarantee 3 months, payment terms 30 days (Half on signing)");
  });

  it("are all the benefits in short, with how to get the rest; in full when every detail was asked for (1.300.0)", async () => {
    clientele({ comp_1: { terms: terms(), benefits: LONG_BENEFITS }, comp_2: { benefits: benefits({ preOffer: [] }) } });
    expect(await clientPoints(client(), [shows("client_benefits", "comp_1", "Northwind")])).toBe([
      "\n\n- Annual leave: Executive 16 days · Manager 20 days · Up to 5 days carried forward…", "- Medical: Outpatient RM 150 a visit at the panel clinics · Hospital RM 90,000 a year · +2 more",
      "- Work mode: Hybrid · 3 days in the office", "- Before an offer: Reference check · Background check…", "\nAsk \"show me the full list\" for everything that is saved.",
    ].join("\n"));
    const all = await clientPoints(client(), [shows("client_benefits", "comp_1", "Northwind", undefined, true)]);
    for (const said of ["Maternity: RM 6,000, after confirmation", "Life cover: 24 months of basic salary", "Reference check: yes (Two, one a superior)"]) expect(all).toContain(said);
    expect(all).not.toContain("full list");
    expect(await clientPoints(client(), [shows("client_benefits", "comp_2", "Bluewater")]), "nothing more is saved").toBe("\n\n- Annual leave: Executive 16 days · Manager 20 days · Carried forward: up to 5 days\n- Dental & optical: RM 600 a year");
  });

  it("say nothing where nothing is saved (the answer says so), and say so when they cannot be read now", async () => {
    clientele({ comp_1: { terms: NO_TERMS, benefits: NO_BENEFITS } });
    expect(await clientPoints(client(), [shows("client_terms", "comp_1", "Northwind"), shows("client_benefits", "comp_1", "Northwind")])).toBe("");
    expect(await clientPoints(client(), [shows("client_terms", "comp_9", "Gone")])).toBe("\n\n- HyPlug could not read it just now: ask again, or open Bola in HyPlug.");
  });

  it("are read once while the companion asks for the chat again and again", async () => {
    const read = clientele({ comp_1: { terms: terms() } }), one = client();
    await clientPoints(one, [shows("client_terms", "comp_1", "Northwind")]);
    await clientPoints(one, [shows("client_terms", "comp_1", "Northwind")]);
    expect(read).toEqual(["terms comp_1"]);
  });
});

describe("read aloud", () => {
  it("are the rates or the benefits asked for, not the conditions", async () => {
    clientele({ comp_1: { terms: terms({ notes: "One free replacement." }), benefits: benefits() }, comp_2: { terms: TWO_RATES } });
    expect(await clientAloud(client(), [shows("client_terms", "comp_1", "Northwind")])).toBe("Fee: 20%\nGuarantee: 3 months\nPayment terms: 30 days");
    expect(await clientAloud(client(), [shows("client_benefits", "comp_1", "Northwind", ["dental_optical"])])).toBe("Dental & optical: RM 600 a year");
    expect(await clientAloud(client(), [shows("client_terms", "comp_1", "Northwind"), shows("client_terms", "comp_2", "Bluewater")]))
      .toBe("Northwind.\nFee: 20%\nGuarantee: 3 months\nPayment terms: 30 days\nBluewater.\nBelow RM 120,000: fee 18%, guarantee 2 months, payment terms 14 days\nRM 120,000 and above: fee 25%, guarantee 3 months, payment terms 30 days (Half on signing)");
  });

  it("are all the benefits in short, with a pause where the card has a dot (1.300.0)", async () => {
    clientele({ comp_1: { benefits: LONG_BENEFITS } });
    expect(await clientAloud(client(), [shows("client_benefits", "comp_1", "Northwind")])).toBe([
      "Annual leave: Executive 16 days; Manager 20 days; Up to 5 days carried forward", "Medical: Outpatient RM 150 a visit at the panel clinics; Hospital RM 90,000 a year; and 2 more",
      "Work mode: Hybrid; 3 days in the office", "Before an offer: Reference check; Background check",
    ].join("\n"));
  });

  it("leave a long list to the screen, and say nothing where nothing is saved or nothing could be read", async () => {
    const row = (i: number) => ({ key: `b${String(i)}`, label: `Benefit ${String(i)}`, value: "x ".repeat(90).trim(), remarks: null });
    clientele({ comp_1: { benefits: benefits({ benefits: [row(1), row(2), row(3)], preOffer: [] }) }, comp_2: { benefits: benefits({ benefits: [{ ...row(1), value: "y ".repeat(250).trim() }], preOffer: [] }) }, comp_3: { terms: NO_TERMS } });
    const said = await clientAloud(client(), [shows("client_benefits", "comp_1", "Northwind", undefined, true)]);
    expect(said.split("\n").map((l) => l.slice(0, 27))).toEqual(["Benefit 1: x x x x x x x x ", "Benefit 2: x x x x x x x x ", "The rest is on the screen."]);
    expect(await clientAloud(client(), [shows("client_benefits", "comp_2", "Bluewater", undefined, true)])).toBe("It is on the screen.");
    expect(await clientAloud(client(), [shows("client_terms", "comp_3", "Contoh")])).toBe("");
    expect(await clientAloud(client(), [shows("client_terms", "comp_9", "Gone")])).toBe("");
    expect(await clientAloud(client(), [])).toBe("");
  });
});
