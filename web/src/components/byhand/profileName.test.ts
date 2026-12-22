import { describe, expect, it } from "vitest";

import { nameFromProfile } from "./profileName";

const name = (slug: string) => { const n = nameFromProfile(`https://www.linkedin.com/in/${slug}`); return [n.firstName, n.lastName]; };

describe("the name in a LinkedIn profile's link", () => {
  it("is taken when its words are plainly a name, without the number LinkedIn adds", () => {
    expect(name("dana-lim")).toEqual(["Dana", "Lim"]);
    expect(name("arif-rahman-4b7a21910")).toEqual(["Arif", "Rahman"]);
    expect(name("nur-aisyah-binti-ahmad-88123")).toEqual(["Nur Aisyah Binti", "Ahmad"]);
    expect(name("mei-tan")).toEqual(["Mei", "Tan"]);
    expect(name("jos%C3%A9-garc%C3%ADa")).toEqual(["José", "García"]);
  });

  it("is left empty when they are not: one word, an initial, a job, letters and numbers, a broken code", () => {
    for (const slug of ["danalim", "dana-l", "dana-lim-cpa", "hr-recruiter", "mei2-tan", "dana-lim-4b7a-x9", "the-real-mei-tan", "%E0%A4%A", "", "a-b-c-d-e-f"]) {
      expect(name(slug), slug).toEqual(["", ""]);
    }
  });
});
