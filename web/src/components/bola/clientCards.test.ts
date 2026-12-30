import { describe, expect, it } from "vitest";

import { benefitAsked, clientCards, showsClient, stepAsked } from "./clientCards";
import { shows } from "./clientFixtures";

describe("the clients an answer shows (1.299.0)", () => {
  it("are one card each, in the answer's order, with their terms, their benefits or both, and the benefits asked for", () => {
    const note = { kind: "note" as const, label: "Candidate 1", candidateId: "can_1", text: "Prefers calls after 6pm." };
    expect([note, shows("client_terms", "comp_1", "Northwind")].map(showsClient)).toEqual([false, true]);
    expect(clientCards([note])).toEqual([]);
    expect(clientCards([
      shows("client_benefits", "comp_1", "Northwind", ["annual_leave"]), note, shows("client_terms", "comp_2", "Bluewater Logistics"), shows("client_terms", "comp_1", "Northwind"),
    ])).toEqual([
      { id: "comp_1", name: "Northwind", terms: true, benefits: true, items: ["annual_leave"] },
      { id: "comp_2", name: "Bluewater Logistics", terms: true, benefits: false },
    ]);
    expect(clientCards([shows("client_benefits", "comp_1", "Northwind", undefined, true)]), "every detail was asked for").toEqual([{ id: "comp_1", name: "Northwind", terms: false, benefits: true, full: true }]);
  });

  it("show the benefits and steps asked for, as far as something is saved of them; asked for none, all that is", () => {
    const leave = { key: "annual_leave", label: "Annual leave", value: "16 days", remarks: null }, blank = { ...leave, key: "medical", value: null };
    expect([benefitAsked(leave), benefitAsked(blank)]).toEqual([true, false]);
    expect([benefitAsked(leave, ["medical"]), benefitAsked(blank, ["medical"]), benefitAsked(leave, ["medical", "annual_leave"])]).toEqual([false, false, true]);
    const check = { key: "reference_check", label: "Reference check", applies: false, remarks: null };
    expect([stepAsked(check), stepAsked({ ...check, applies: null }), stepAsked({ ...check, applies: null, remarks: "By the client" }), stepAsked(check, ["identity"])]).toEqual([true, false, true, false]);
  });
});
