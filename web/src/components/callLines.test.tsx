import { describe, expect, it } from "vitest";

import { callLines } from "./callLines";

describe("a call note's lines", () => {
  it("are each a section's label and its answer, the call's own header left out", () => {
    expect(callLines("Call on 8 Nov 2026 by Aina\n\nRFL: wants regional scope\nNotes in passing")).toEqual([
      { label: "RFL", text: "wants regional scope" }, { label: null, text: "Notes in passing" },
    ]);
  });

  it("take a long section's label, as a contact's business development call has", () => {
    expect(callLines("Hiring needs (roles, headcount, seniority): two finance managers")).toEqual([
      { label: "Hiring needs (roles, headcount, seniority)", text: "two finance managers" },
    ]);
    expect(callLines(`${"x".repeat(61)}: too long to be a label`)[0]?.label, "a sentence with a colon stays a sentence").toBeNull();
  });
});
