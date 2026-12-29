import { describe, expect, it } from "vitest";

import { conditionsOf } from "./termsNotes";

const about = (notes: string) => conditionsOf(notes).map((c) => [c.about, c.lines.length]);

describe("the conditions kept with a client's terms", () => {
  it("stand in their own order, neighbours of a kind under one word", () => {
    const notes = [
      "Yearly pay counts salary, fixed bonus and allowances", "A replacement is found within 6 weeks; if none, a credit note of 50%", "No refund after a retrenchment",
      "The full fee is due on the first day", "Overdue invoices carry 1.5% a month", "SST is added", "A candidate we introduced and hired within 12 months is charged", "Either side ends the agreement with 30 days' notice",
      "Parking is free",
    ].join("\n");
    expect(about(notes)).toEqual([["Fee", 1], ["Replacement or refund", 2], ["Payment", 2], ["Tax", 1], ["Introductions", 1], ["The agreement", 1], ["Other", 1]]);
    expect(conditionsOf(notes).flatMap((c) => c.lines).join("\n"), "every line as it was written, none lost").toBe(notes);
  });

  it("keep a line that goes on from the one before with it", () => {
    expect(about("Credit note when no replacement is found:\n1st month: 60% of the fee\n2nd month: 40% of the fee\nFees are in ringgit")).toEqual([["Replacement or refund", 3], ["Fee", 1]]);
  });

  it("know what a word means here: a fee that is not refundable or a guaranteed bonus is about the fee", () => {
    expect(about("The minimum fee is non-refundable")).toEqual([["Fee", 1]]);
    expect(about("Salary includes a guaranteed bonus")).toEqual([["Fee", 1]]);
    expect(about("")).toEqual([]);
    expect(conditionsOf("- SST is added")).toEqual([{ about: "Tax", lines: ["SST is added"] }]);
  });
});
