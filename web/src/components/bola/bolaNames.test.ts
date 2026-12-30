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

  it("names clients' contacts too, each by their own label", () => {
    const both = [...people, { label: "Contact 4", candidateId: "n4", name: "Mei Tan" }, { label: "Contact 5", candidateId: "n5", name: null }];
    expect(withNames("Contact 4 is the HR Manager; candidate 1 met the contact 4.", both)).toBe("Mei Tan is the HR Manager; Dana Lim met Mei Tan.");
    expect(withNames("Contacts 4 and 5, or a contact 5.", both)).toBe("Mei Tan and a contact, or a contact.");
    expect(withNames("Candidate 4 and Contact 1 are nobody.", both)).toBe("Candidate 4 and Contact 1 are nobody.");
  });

  it("leaves whom to contact as written", () => {
    const both = [{ label: "Contact 1", candidateId: "n1", name: "Mei Tan" }, { label: "Contact 2", candidateId: "n2", name: "Arif Rahman" }];
    expect(withNames("Contact 2 people today, then contact 1 more. Contact 2 first.", both)).toBe("Contact 2 people today, then contact 1 more. Arif Rahman first.");
    expect(withNames("Contacts 1 and 2 new leads", both)).toBe("Contacts 1 and 2 new leads");
  });

  it("leaves labels it does not know, and text with no people, as written", () => {
    expect(withNames("Candidate 3 is new.", people)).toBe("Candidate 3 is new.");
    expect(withNames("Candidate 1", [])).toBe("Candidate 1");
  });
});
