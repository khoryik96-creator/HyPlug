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

  it("leaves a number with its unit after the word candidate as written", () => {
    expect(withNames("You placed a candidate 2 weeks ago; chase the candidate 1 day after.", people))
      .toBe("You placed a candidate 2 weeks ago; chase the candidate 1 day after.");
    expect(withNames("Candidate 1 days ago became Candidate 12.", people)).toBe("Candidate 1 days ago became Arif Rahman.");
  });

  it("names several candidates at once", () => {
    expect(withNames("Candidates 1 and 12 are at Interview; chase candidates 1, 2 or 12.", people))
      .toBe("Dana Lim and Arif Rahman are at Interview; chase Dana Lim, a candidate or Arif Rahman.");
    expect(withNames("Candidates 1 and 3 applied.", people)).toBe("Candidates 1 and 3 applied."); // one it does not know: as written
  });

  it("leaves labels it does not know, and text with no people, as written", () => {
    expect(withNames("Candidate 3 is new.", people)).toBe("Candidate 3 is new.");
    expect(withNames("Candidate 1", [])).toBe("Candidate 1");
  });
});
