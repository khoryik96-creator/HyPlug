import { describe, expect, it } from "vitest";

import type { Benefit, Step } from "../benefitRows";
import { gistEnd, gistOf, gistsOf, rangeOf, stepsGist } from "./benefitsGist";

const saved = (over: Partial<Benefit>): Benefit => ({ key: "k", label: "Benefit", value: null, remarks: null, ...over });
/** A line as it reads, with its end. */
const line = (over: Partial<Benefit>, grades: string[] = []) => { const g = gistOf(saved(over), grades); return `${g.text}${gistEnd(g)}`; };
const by = (values: Record<string, string>) => ({ value: null, byGrade: Object.entries(values).map(([grade, value]) => ({ grade, value })) });
const step = (label: string, applies: boolean | null, remarks: string | null = null): Step => ({ key: label, label, applies, remarks });

describe("a benefit in short (1.300.0)", () => {
  it("is all of it where that fits on a line", () => {
    expect(line({ value: "Hybrid", remarks: "3 days in the office" })).toBe("Hybrid · 3 days in the office");
    expect(line({ value: "13th month salary." })).toBe("13th month salary");
    expect(line({ value: "20 days for office staff\n26 days for teaching staff" })).toBe("20 days for office staff · 26 days for teaching staff");
    expect(line({ label: "Annual leave", value: "Annual leave: 18 days a year" }), "its own name is not said twice").toBe("18 days a year");
    expect(gistOf(saved({ value: "Hybrid" }))).toMatchObject({ left: 0, more: false });
  });

  it("begins as the benefit does, then has what says how much, and counts what it leaves out", () => {
    expect(line({ value: "Outpatient: panel clinics, RM 150 a visit, up to RM 3,000 a year (single)\nSpecialist: with a referral letter\nHospital: room and board RM 350 a day, RM 120,000 a year\nGroup term life: 36 months of basic salary" }))
      .toBe("Outpatient: panel clinics, RM 150 a visit · Hospital: room and board RM 350 a day · +2 more");
    // Leaves only named have the room that those with days leave.
    expect(line({ value: "Birthday leave; Wedding leave; Sick leave: up to 28 days a year without a hospital stay; Hospital leave: 60 days a year; Exam leave: 6 days a year, paid" }))
      .toBe("Birthday leave · Sick leave: up to 28 days a year · Hospital leave 60 days a year · +2 more");
    expect(line({ value: "Tuition support · Commuter pass · Backup child care · Company phone and laptop · Discounts at partner shops" }))
      .toBe("Tuition support · Commuter pass · Backup child care · Company phone and laptop · +1 more");
  });

  it("ends a long text where a clause does, never in the middle of what it says", () => {
    expect(line({ value: "Yearly bonus: discretionary, based on how the company and the person did, usually paid with the salary of December" }))
      .toBe("Yearly bonus: discretionary, based on how the company and the person did…");
    expect(line({ value: "Work from home: no work from home policy; Exceptions: agreed with the head of department and never for longer than two weeks at a time" }), "what it says is not turned round")
      .toBe("Work from home: no work from home policy · +1 more");
    expect(line({ value: "0-2 months of basic salary (Executive), 0-3 months of basic salary (Manager), 0-4 months of basic salary (Director)" }), "never a figure without whose it is")
      .toBe("0-2 months of basic salary (Executive), 0-3 months of basic salary (Manager)…");
    expect(line({ value: `Treatment ${"at any of the clinics that the company has an agreement with in the state ".repeat(2)}` })).toBe("Treatment at any of the clinics that the company has an agreement with in the state…");
    expect(line({ value: "x".repeat(120) }), "one long word").toBe(`${"x".repeat(84)}…`);
  });

  it("keeps the parts of one thing together, and drops a long bracket from a name but not a short one", () => {
    expect(line({ value: "Sick leave (MC): 14 days (below 2 years)\n18 days (2 to 5 years)\n22 days (above 5 years)\nHospital leave: 60 days" })).toBe("Sick leave (MC) 14 days · Hospital leave 60 days…");
    expect(line({ value: "EPF (employer): 13% of the monthly salary\nEPF (employee): 11% of the monthly salary\nGroup cover (life, accident and critical illness): RM 90,000" }))
      .toBe("EPF (employer) 13% of the monthly salary · EPF (employee) 11% of the monthly salary · +1 more");
    expect(line({ value: "Glasses (frames and lenses or contact lenses): RM 250 every 2 years, with the receipt\nDental: RM 600 a year, panel dentists" })).toBe("Glasses RM 250 every 2 years · Dental RM 600 a year…");
  });
});

describe("a benefit by grade in short", () => {
  const GRADES = ["Executive", "Manager", "Director"];
  it("names each grade where there is room, else goes from the lowest to the highest", () => {
    expect(line(by({ Executive: "16 days", Manager: "20 days", Director: "25 days" }), GRADES)).toBe("Executive 16 days · Manager 20 days · Director 25 days");
    expect(line(by({ Executive: "16 days, +1 day every 2 years of service, up to 20", Manager: "20 days, +1 day every 2 years of service, up to 24", Director: "25 days" }), GRADES)).toBe("Executive 16 days · Manager 20 days · Director 25 days…");
    const many = Object.fromEntries(["Junior executive", "Senior executive", "Assistant manager", "Manager", "Senior manager"].map((g, i) => [g, `${String(14 + 2 * i)} days a year`]));
    expect(line(by(many), Object.keys(many))).toBe("14–22 days a year, by grade…");
    expect(line(by({ Executive: "RM 500 a year", Manager: "RM 500 a year", Director: "RM 500 a year" }), GRADES), "the same for all").toBe("RM 500 a year");
  });

  it("says what each thing comes to over the grades where they get the same things", () => {
    const g = by({
      Executive: "Outpatient: RM 1,500 a year\nHospital: RM 60,000 a year, room RM 200\nLife cover: 24 months of salary",
      Manager: "Outpatient: RM 3,000 a year\nHospital: RM 100,000 a year, room RM 300\nLife cover: 36 months of salary", Director: "Outpatient: as charged\nHospital: RM 250,000 a year, room RM 500\nLife cover: 48 months of salary",
    });
    expect(line(g, GRADES)).toBe("Outpatient RM 1,500 a year / RM 3,000 a year / as charged, by grade · +2 more");
    expect(line(by({ Executive: "Dental: RM 300 a year, own only\nOptical: RM 250 every 2 years", Manager: "Dental: RM 800 a year, with the family\nOptical: RM 600 every 2 years" }), ["Executive", "Manager"]))
      .toBe("Dental RM 300–800 a year · Optical RM 250–600 every 2 years, by grade…");
  });

  it("says who gets what not every grade does", () => {
    expect(line(by({ Manager: "Car allowance RM 1,200", Director: "Company car" }), GRADES)).toBe("Manager: Car allowance RM 1,200 · Director: Company car");
    expect(line(by({ Manager: "Car: RM 900\nPhone: RM 100", Director: "Car: RM 1,500\nPhone: RM 100" }), GRADES)).toBe("Car RM 900–1,500 for Manager, Director, by grade · Phone RM 100 for Manager, Director");
    expect(line(by({ Executive: "Phone: RM 60\nLaptop: yes", Manager: "Phone: RM 120\nLaptop: yes\nCar park: free" }), ["Executive", "Manager"])).toBe("Phone RM 60–120, by grade · Laptop: yes · Car park: free for Manager");
    expect(line(by({ Executive: "Cover: own only, with a card", Manager: "Cover: own only, with a card, and the family from the day of confirmation on, up to four children" }), ["Executive", "Manager"]), "in short they would read the same").toMatch(/^Cover: own only, with a card \/ own only/);
  });

  it("puts figures from the lowest to the highest whatever their order", () => {
    expect(rangeOf(["RM 10,000 a year", "RM 9,500 a year", "RM 12,000 a year"])).toBe("RM 9,500–12,000 a year");
    expect(rangeOf(["RM 250 every 2 years", "RM 600 every 2 years"])).toBe("RM 250–600 every 2 years");
    expect(rangeOf(["14 days", "14 days"])).toBe("14 days");
    for (const apart of [["1 month", "2 months"], ["16 days", "as charged"], ["2 of 3 days", "4 of 5 days"], ["0-2 months", "0-4 months"], ["1 to 3 months", "2 to 3 months"], []]) expect(rangeOf(apart), apart.join(" / ")).toBeNull();
  });
});

describe("the steps before an offer in short", () => {
  it("are those the client takes; what is not known is not said to be one", () => {
    const g = stepsGist([step("Reference check", true, "2 referees"), step("Health screening", true), step("Background check", false), step("NRIC", null, "Ask the client"), step("Payslips", null)]);
    expect(g).toMatchObject({ label: "Before an offer", text: "Reference check · Health screening", more: true });
    expect(stepsGist([step("Reference check", true), step("Payslips", null)])).toMatchObject({ text: "Reference check", more: false });
    expect(stepsGist([step("Reference check", false), step("NRIC copy", false)])?.text).toBe("no reference check · no NRIC copy");
    expect(stepsGist([step("NRIC", null, "Ask the client")])?.text).toBe("NRIC: not known");
    expect(stepsGist([step("Payslips", null)])).toBeNull();
  });

  it("come after the benefits, each of which has something saved", () => {
    expect(gistsOf([saved({ label: "Leave", value: "16 days" }), saved({ label: "Blank", value: " " })], [step("Reference check", true)], []).map((g) => `${g.label}: ${g.text}`)).toEqual(["Leave: 16 days", "Before an offer: Reference check"]);
  });
});
