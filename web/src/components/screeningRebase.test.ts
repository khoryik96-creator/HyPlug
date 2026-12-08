import { expect, it } from "vitest";

import { testCandidate } from "../test-utils";
import { baseOf, rebase } from "./screeningRebase";

it("keeps what was typed on the call over a newer version, and tells when the same field changed there too", () => {
  const was = testCandidate({ nationality: "MY", currentCompany: "Contoh Berhad" });
  const old = baseOf(was);
  const typed = { profile: { ...old.profile, nationality: "SG" }, availability: "passive" as const, salary: { ...old.salary, salaryNotes: "Wants 10% more" } };

  const cv = rebase(old, testCandidate({ ...was, version: was.version + 1, currentCompany: "Maju Foods" }), typed);
  expect(cv.clash).toBe(false);
  expect([cv.base.version, cv.profile.nationality, cv.profile.currentCompany, cv.availability, cv.salary.salaryNotes])
    .toEqual([was.version + 1, "SG", "Maju Foods", "passive", "Wants 10% more"]); // theirs where not typed here

  const same = rebase(old, testCandidate({ ...was, version: was.version + 1, nationality: "SG" }), typed);
  expect(same.clash, "both set it to the same").toBe(false);
  const other = rebase(old, testCandidate({ ...was, version: was.version + 1, nationality: "ID" }), typed);
  expect([other.clash, other.profile.nationality]).toEqual([true, "SG"]);
});
