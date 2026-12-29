import { describe, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { blankBenefit, blankStep, type Benefit, type Row, type Step } from "./benefitRows";
import { fillFrom, markNow } from "./benefitsFill";

const row = <T,>(item: T): Row<T> => ({ item, hint: "", retired: false });
const reading: Schemas["CompanyBenefitsReading"] = {
  id: "brd_1", companyId: "comp_1", status: "done", source: "text", fileName: null, error: null, items: 5, found: 4,
  createdAt: "2026-12-21T00:00:00Z", grades: ["executive", "Manager"], notPlaced: ["Company laptop"], checkThese: [],
  benefits: [
    { key: "annual_leave", byGrade: [{ grade: "Executive", value: "18 days" }, { grade: "manager", value: "21 days" }] },
    { key: "dental_optical", value: "Covered", remarks: null },
    { key: "fixed_bonus", value: "13th month" },
  ],
  preOffer: [{ key: "reference_check", applies: true, remarks: "2 referees" }],
};

describe("Bola's reading over the Benefits form", () => {
  it("fills what it found, keeps what it did not, and marks each change with what it said before", () => {
    const benefits: Row<Benefit>[] = [
      row({ key: "annual_leave", label: "Annual leave", value: "14 days", remarks: "Rising with service" }),
      row(blankBenefit({ key: "dental_optical", label: "Dental & optical" })),
      row({ key: "fixed_bonus", label: "Fixed bonus", value: "13th month", remarks: null }),
      row({ key: "medical", label: "Medical", value: "RM 1,500", remarks: null }),
    ];
    const steps: Row<Step>[] = [row(blankStep({ key: "reference_check", label: "Reference check" })), row(blankStep({ key: "health_screening", label: "Health screening" }))];
    const got = fillFrom(reading, ["Executive"], benefits, steps);
    expect(got.grades).toEqual(["Executive", "Manager"]);
    expect(got.benefits[0]?.item).toEqual({ key: "annual_leave", label: "Annual leave", value: null, remarks: "Rising with service",
      byGrade: [{ grade: "Executive", value: "18 days" }, { grade: "Manager", value: "21 days" }] });
    expect(got.benefits[1]?.item.value).toBe("Covered");
    expect(got.benefits[3]?.item.value, "not found: kept").toBe("RM 1,500");
    expect(got.steps[0]?.item).toMatchObject({ applies: true, remarks: "2 referees" });
    expect(got.marks).toEqual({
      "b:annual_leave:value": { was: "14 days" },
      "b:annual_leave:remarks": { was: "Rising with service", kept: true },
      "b:dental_optical:value": { was: null },
      "p:reference_check:applies": { was: null },
      "p:reference_check:remarks": { was: null },
    });
  });

  it("changes nothing where the same facts only stand apart otherwise (a line each, with a capital letter, since 1.298.0)", () => {
    const facts = ["18 days", "21 days after 5 years", "Carry forward: 5 days"];
    const read = { ...reading, grades: [],
      benefits: [{ key: "annual_leave", value: facts.join("\n"), remarks: "Pro rata\nAsk early" },
        { key: "medical", byGrade: [{ grade: "Executive", value: "Clinic: RM 900\nWard: RM 200" }] }],
      preOffer: [{ key: "reference_check", applies: true, remarks: "2 referees\nLast 5 years" }] };
    const benefits: Row<Benefit>[] = [
      row({ key: "annual_leave", label: "Annual leave", value: facts.join("; "), remarks: "Pro rata; ask early" }),
      row({ key: "medical", label: "Medical", value: null, remarks: null, byGrade: [{ grade: "Executive", value: "clinic: RM 900; Ward: RM 200" }] }),
    ];
    const steps: Row<Step>[] = [row({ key: "reference_check", label: "Reference check", applies: true, remarks: "2 referees; last 5 years" })];
    const got = fillFrom(read, ["Executive"], benefits, steps);
    expect(got.marks).toEqual({});
    expect([got.benefits, got.steps]).toEqual([benefits, steps]);
    const more = { ...read, benefits: [{ key: "annual_leave", value: [...facts, "Birthday off"].join("\n") }] };
    expect(fillFrom(more, [], benefits, steps).marks["b:annual_leave:value"], "one fact more is a change").toEqual({ was: facts.join("; ") });
  });

  it("points at a remark the text says nothing for only beside what Bola changed, until it is taken away (1.298.0)", () => {
    const benefits: Row<Benefit>[] = [
      row({ key: "annual_leave", label: "Annual leave", value: "14 days", remarks: "Ask two weeks early" }),
      row({ key: "fixed_bonus", label: "Fixed bonus", value: "13th month", remarks: "Paid in December" }),
      row({ key: "medical", label: "Medical", value: "RM 1,500", remarks: "Panel clinics" }),
    ];
    const steps: Row<Step>[] = [
      row({ key: "reference_check", label: "Reference check", applies: false, remarks: "Not needed" }),
      row({ key: "health_screening", label: "Health screening", applies: true, remarks: "Panel clinic" }),
    ];
    const read = { ...reading, grades: [], benefits: [{ key: "annual_leave", value: "18 days" }, { key: "fixed_bonus", value: "13th month" }],
      preOffer: [{ key: "reference_check", applies: true, remarks: null }, { key: "health_screening", applies: true, remarks: " " }] };
    const got = fillFrom(read, [], benefits, steps);
    expect(got.marks).toEqual({
      "b:annual_leave:value": { was: "14 days" },
      "b:annual_leave:remarks": { was: "Ask two weeks early", kept: true },
      "p:reference_check:applies": { was: "No" },
      "p:reference_check:remarks": { was: "Not needed", kept: true },
    });
    expect([got.benefits[0]?.item.remarks, got.steps[0]?.item.remarks], "kept, never taken away by itself").toEqual(["Ask two weeks early", "Not needed"]);
    const kept = got.marks["b:annual_leave:remarks"];
    expect([markNow(kept, "Ask two weeks early"), markNow(kept, ""), markNow({ was: "x" }, "")]).toEqual([kept, { was: "Ask two weeks early" }, { was: "x" }]);
  });

  it("keeps the values of grades the text does not name", () => {
    const read = { ...reading, grades: ["Executive", "Manager"],
      benefits: [{ key: "annual_leave", byGrade: [{ grade: "Executive", value: "18 days" }, { grade: "Manager", value: "21 days" }] },
        { key: "medical", byGrade: [{ grade: "Manager", value: "RM 3,000" }] }] };
    const benefits: Row<Benefit>[] = [
      row({ key: "annual_leave", label: "Annual leave", value: null, remarks: null,
        byGrade: [{ grade: "Executive", value: "14 days" }, { grade: "Manager", value: "16 days" }, { grade: "Director", value: "20 days" }] }),
      row({ key: "medical", label: "Medical", value: "RM 1,500", remarks: null }),
    ];
    const got = fillFrom(read, ["Executive", "Manager", "Director"], benefits, []);
    expect(got.grades).toEqual(["Executive", "Manager", "Director"]);
    expect(got.benefits[0]?.item.byGrade, "Director kept").toEqual([
      { grade: "Executive", value: "18 days" }, { grade: "Manager", value: "21 days" }, { grade: "Director", value: "20 days" }]);
    expect(got.benefits[1]?.item.byGrade, "the flat value stays every other grade's").toEqual([
      { grade: "Executive", value: "RM 1,500" }, { grade: "Manager", value: "RM 3,000" }, { grade: "Director", value: "RM 1,500" }]);
  });
});
