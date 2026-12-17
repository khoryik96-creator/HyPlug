import { describe, expect, it } from "vitest";
import { withNames } from "./bolaNames";

const people = [
  { label: "Candidate 1", candidateId: "c1", name: "Dana Lim" },
  { label: "Candidate 2", candidateId: "c2", name: null },
  { label: "Candidate 12", candidateId: "c12", name: "Arif Rahman" },
];

describe("withNames", () => {
  it("puts each candidate's name back in place of their label", () => {
    expect(withNames("Candidate 1 is at Interview; chase Candidate 12 today.", people))
      .toBe("Dana Lim is at Interview; chase Arif Rahman today.");
  });

  it("drops the article before a label, whatever its case", () => {
    expect(withNames("Call the candidate 1 back.", people)).toBe("Call Dana Lim back.");
  });

  it("says a candidate for someone the reader can no longer see", () => {
    expect(withNames("Candidate 2 withdrew.", people)).toBe("a candidate withdrew.");
    expect(withNames("Call the Candidate 2.", people)).toBe("Call the candidate.");
  });

  it("leaves labels it does not know, and text with no people, as written", () => {
    expect(withNames("Candidate 3 is new.", people)).toBe("Candidate 3 is new.");
    expect(withNames("Candidate 1", [])).toBe("Candidate 1");
  });
});
