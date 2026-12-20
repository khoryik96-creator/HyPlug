import { describe, expect, it } from "vitest";

import { placeFill, placeFrom } from "./companyPlace";

describe("a company's place from LinkedIn (1.236.0)", () => {
  it("is the headquarters' city and the country it names, a US state being the United States", () => {
    expect(placeFrom("Tampa, Florida")).toEqual({ city: "Tampa", country: "US" });
    expect(placeFrom("Shah Alam, Selangor")).toEqual({ city: "Shah Alam", country: "MY" });
    expect(placeFrom("Lyon, Auvergne-Rhône-Alpes"), "a country it cannot name is none").toEqual({ city: "Lyon", country: "" });
    expect(placeFrom("")).toEqual({ city: "", country: "" });
  });

  it("never keeps LinkedIn's city with a country guessed from elsewhere: the job ad found in Malaysia", () => {
    const guess = { country: "MY" };
    expect(placeFill({ city: "", country: "MY" }, guess, "Tampa, Florida"), "not Tampa, Malaysia").toEqual({ city: "Tampa", country: "US" });
    expect(placeFill({ city: "", country: "MY" }, guess, "Lyon, Auvergne-Rhône-Alpes"), "the guess goes with LinkedIn's city").toEqual({ city: "Lyon", country: "" });
    expect(placeFill({ city: "", country: "MY" }, guess, "Petaling Jaya, Selangor")).toEqual({ city: "Petaling Jaya", country: "MY" });
    expect(placeFill({ city: "", country: "MY" }, guess, ""), "no place on the page: the guess stays").toBeNull();
  });

  it("keeps a place typed in: a country chosen elsewhere keeps LinkedIn's city out, a typed city stays", () => {
    expect(placeFill({ city: "", country: "MY" }, {}, "Tampa, Florida")).toEqual({ city: "", country: "MY" });
    expect(placeFill({ city: "Klang", country: "" }, {}, "Shah Alam")).toEqual({ city: "Klang", country: "MY" });
    expect(placeFill({ city: "Ipoh", country: "MY" }, { city: "Ipoh", country: "MY" }, "Tampa, Florida"), "what an earlier page filled is replaced")
      .toEqual({ city: "Tampa", country: "US" });
    expect(placeFill({ city: "Penang", country: "MY" }, { country: "MY" }, "Tampa, Florida"), "a typed city keeps its guessed country")
      .toEqual({ city: "Penang", country: "MY" });
    expect(placeFill({ city: "", country: "JP" }, {}, "Tokyo, Tokyo"), "a chosen country LinkedIn's words name no other for").toEqual({ city: "Tokyo", country: "JP" });
    expect(placeFill({ city: "", country: "MY" }, {}, "Lyon, Auvergne-Rhône-Alpes"), "not Lyon, Malaysia: every Malaysian place names Malaysia")
      .toEqual({ city: "", country: "MY" });
    expect(placeFill({ city: "Shah Alam", country: "SG" }, { city: "Shah Alam", country: "MY" }, "Lyon, Auvergne-Rhône-Alpes"),
      "an earlier page's city goes, not kept beside a country chosen since").toEqual({ city: "", country: "SG" });
    expect(placeFill({ city: "", country: "SG" }, { country: "SG" }, "Ipoh, Perak"), "a Malaysian state names Malaysia").toEqual({ city: "Ipoh", country: "MY" });
  });

  it("updating a company in HyPlug, replaces its place with LinkedIn's; a country LinkedIn does not name is never cleared", () => {
    expect(placeFill({ city: "Petaling Jaya", country: "MY" }, {}, "Tampa, Florida", true)).toEqual({ city: "Tampa", country: "US" });
    expect(placeFill({ city: "Petaling Jaya", country: "MY" }, {}, "Lyon, Auvergne-Rhône-Alpes", true), "never Lyon, Malaysia: the place stays")
      .toEqual({ city: "Petaling Jaya", country: "MY" });
    expect(placeFill({ city: "", country: "" }, {}, "Lyon, Auvergne-Rhône-Alpes", true)).toEqual({ city: "Lyon", country: "" });
    expect(placeFill({ city: "", country: "JP" }, {}, "Tokyo, Tokyo", true), "as before: its city filled in").toEqual({ city: "Tokyo", country: "JP" });
  });
});
