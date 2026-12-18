import { afterEach, describe, expect, it } from "vitest";

import { onCandidatePage, onScreenPage } from "./bolaScreen";

afterEach(() => { window.location.hash = ""; });

const at = (hash: string) => { window.location.hash = hash; return { candidate: onCandidatePage(), screen: onScreenPage() }; };

describe("What Bola is told of the page open", () => {
  it("names the job, company or contact open, on its own page or one of its pages", () => {
    expect(at("#/jobs/jo_9x2").screen).toEqual({ type: "job", id: "jo_9x2" });
    expect(at("#/companies/comp_4k?tab=jobs").screen).toEqual({ type: "company", id: "comp_4k" });
    expect(at("#/contacts/cont_7m/calls/bd").screen).toEqual({ type: "contact", id: "cont_7m" });
    expect(at("#/candidates/cand_1a/screening")).toEqual({ candidate: "cand_1a", screen: undefined });
  });

  it("names nothing on a list, a page that is not a record's, or an address that does not fit", () => {
    for (const hash of ["", "#/jobs", "#/companies/duplicates", "#/contacts?q=tan", "#/jobs/comp_4k", "#/today"]) {
      expect(at(hash), hash).toEqual({ candidate: undefined, screen: undefined });
    }
  });
});
