// The section the update call no longer has, "Availability and notice" (1.257.0).
import { expect, it } from "vitest";

import { goneWords, withoutGone } from "./goneSections";
import { withGoneSections } from "./noteEditing";

const items = [{ key: "motivation", label: "Interest and motivation" }, { key: "next_steps", label: "Next steps" }];
const answers = { motivation: "Keen", availability: "In March " };
const list = "candidate_update_call";

it("gives its words for Other notes, under its name, and takes them out of the answers", () => {
  expect(goneWords(list, answers, items)).toBe("Availability and notice: In March");
  expect(withoutGone(list, answers, items)).toEqual({ motivation: "Keen" });
  expect(goneWords(list, { motivation: "Keen", availability: " " }, items)).toBe("");
});

it("leaves it to a company that gave it another name and still asks for it, and to the other calls", () => {
  const theirs = [...items, { key: "availability", label: "Can start" }];
  expect(goneWords(list, answers, theirs)).toBe("");
  expect(withoutGone(list, answers, theirs)).toEqual(answers);
  expect(goneWords("contact_update_call", answers, items)).toBe("");
});

it("is among the sections to edit only of a note written in it, where it stands, never twice", () => {
  const body = "Interest and motivation: Keen\nAvailability and notice: In March\nNext steps: Call";
  expect(withGoneSections(list, items, body).map((i) => i.label)).toEqual(["Interest and motivation", "Availability and notice", "Next steps"]);
  expect(withGoneSections(list, items, "Availability and notice: In March").map((i) => i.label)).toEqual(["Availability and notice", "Interest and motivation", "Next steps"]);
  expect(withGoneSections(list, items, "Next steps: Call")).toEqual(items);
  const same = [...items, { key: "availability", label: "Availability and notice" }];
  expect(withGoneSections(list, same, body)).toEqual(same);
});
