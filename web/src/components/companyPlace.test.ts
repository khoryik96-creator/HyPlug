import { describe, expect, it } from "vitest";

import { placeFill, placeFrom, placeIfEmpty } from "./companyPlace";

describe("a company's place from LinkedIn (1.240.0)", () => {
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

  it("takes a US place as the US writes it beside a kept United States: a state's code, Georgia, Washington DC", () => {
    expect(placeFill({ city: "", country: "US" }, {}, "Austin, TX"), "a new company").toEqual({ city: "Austin", country: "US" });
    expect(placeFill({ city: "Dallas", country: "US" }, {}, "Austin, TX", true), "Update from LinkedIn").toEqual({ city: "Austin", country: "US" });
    expect(placeFill({ city: "", country: "US" }, {}, "Atlanta, Georgia")).toEqual({ city: "Atlanta", country: "US" });
    expect(placeFill({ city: "", country: "US" }, {}, "Washington, D.C.")).toEqual({ city: "Washington", country: "US" });
    expect(placeFill({ city: "", country: "MY" }, {}, "Austin, TX"), "not beside Malaysia").toEqual({ city: "", country: "MY" });
  });

  it("keeps a country guessed from the job's location only beside a place that fits it", () => {
    expect(placeFill({ city: "", country: "US" }, { country: "US" }, "Austin, TX"), "guessed US stays").toEqual({ city: "Austin", country: "US" });
    expect(placeFill({ city: "", country: "MY" }, { country: "MY" }, "Seremban, Negri Sembilan"), "spelt either way").toEqual({ city: "Seremban", country: "MY" });
    expect(placeFill({ city: "", country: "JP" }, { country: "JP" }, "Osaka, Osaka"), "Japan, whose places its words would not name, stays")
      .toEqual({ city: "Osaka", country: "JP" });
    expect(placeFill({ city: "", country: "JP" }, { country: "JP" }, "Austin, TX"), "letters that name no country alone: Japan stays")
      .toEqual({ city: "Austin", country: "JP" });
    expect(placeFill({ city: "", country: "JP" }, { country: "JP" }, "Shah Alam, Selangor")).toEqual({ city: "Shah Alam", country: "MY" });
    expect(placeFill({ city: "", country: "IN" }, { country: "IN" }, "Austin, TX"), "not Austin, India, nor a US made up").toEqual({ city: "Austin", country: "" });
    expect(placeFill({ city: "", country: "ID" }, { country: "ID" }, "Paris, Île-de-France"), "not Paris, Indonesia").toEqual({ city: "Paris", country: "" });
    expect(placeFill({ city: "", country: "IN" }, { country: "IN" }, "Bengaluru, Karnataka"), "a place it cannot tie to India: to be chosen")
      .toEqual({ city: "Bengaluru", country: "" });
    expect(placeFill({ city: "", country: "MY" }, { country: "MY" }, "Tbilisi, Georgia"), "Georgia the country, not a US state")
      .toEqual({ city: "Tbilisi", country: "" });
  });

  it("takes a closing state code or D.C. as the US only beside a US kept: elsewhere the letters are another country's", () => {
    expect(placeFill({ city: "", country: "AU" }, { country: "AU" }, "Perth, WA")?.country, "Western Australia, not Washington").not.toBe("US");
    expect(placeFill({ city: "Sydney", country: "AU" }, {}, "Perth, WA", true), "Update from LinkedIn").toEqual({ city: "Perth", country: "AU" });
    expect(placeFill({ city: "", country: "CO" }, { country: "CO" }, "Bogotá, D.C."), "Bogotá's district").toEqual({ city: "Bogotá", country: "CO" });
    expect(placeFill({ city: "Roma", country: "IT" }, {}, "Milano, MI", true), "Milan's province").toEqual({ city: "Milano", country: "IT" });
    expect(placeFill({ city: "", country: "IN" }, { country: "IN" }, "Dehradun, UT")?.country).not.toBe("US");
    expect(placeFill({ city: "", country: "" }, {}, "Perth, WA"), "no US made up").toEqual({ city: "Perth", country: "" });
    expect(placeFill({ city: "", country: "US" }, {}, "Austin, TX"), "a US kept").toEqual({ city: "Austin", country: "US" });
    expect(placeFill({ city: "", country: "US" }, { country: "US" }, "Austin, TX"), "a US guessed").toEqual({ city: "Austin", country: "US" });
  });

  it("never moves a US company to Malaysia for a city name Malaysia has too", () => {
    expect(placeFill({ city: "Round Rock", country: "US" }, {}, "Georgetown, Texas", true)).toEqual({ city: "Georgetown", country: "US" });
    expect(placeFill({ city: "", country: "" }, {}, "George Town, Cayman Islands", true)).toEqual({ city: "George Town", country: "KY" });
  });

  it("knows a Malaysian place however it is written, and city-only headquarters, beside a kept Malaysia", () => {
    expect(placeFill({ city: "", country: "MY" }, {}, "George Town, Pinang")).toEqual({ city: "George Town", country: "MY" });
    expect(placeFill({ city: "", country: "MY" }, {}, "Kota Kinabalu")).toEqual({ city: "Kota Kinabalu", country: "MY" });
    expect(placeFill({ city: "Klang", country: "MY" }, {}, "Kuching", true), "Update from LinkedIn").toEqual({ city: "Kuching", country: "MY" });
    expect(placeFill({ city: "", country: "MY" }, {}, "Bukit Jalil, Wilayah Persekutuan Kuala Lumpur")).toEqual({ city: "Bukit Jalil", country: "MY" });
  });

  it("updating a company in HyPlug, replaces its place with LinkedIn's; a country LinkedIn does not name is never cleared", () => {
    expect(placeFill({ city: "Petaling Jaya", country: "MY" }, {}, "Tampa, Florida", true)).toEqual({ city: "Tampa", country: "US" });
    expect(placeFill({ city: "Petaling Jaya", country: "MY" }, {}, "Lyon, Auvergne-Rhône-Alpes", true), "never Lyon, Malaysia: the place stays")
      .toEqual({ city: "Petaling Jaya", country: "MY" });
    expect(placeFill({ city: "", country: "" }, {}, "Lyon, Auvergne-Rhône-Alpes", true)).toEqual({ city: "Lyon", country: "" });
    expect(placeFill({ city: "", country: "JP" }, {}, "Tokyo, Tokyo", true), "as before: its city filled in").toEqual({ city: "Tokyo", country: "JP" });
  });

  it("for a company in HyPlug whose page is picked, fills only what is empty, and only from one place", () => {
    const fill = (city: string, country: string, hq: string) => placeIfEmpty({ city, country }, hq).fill;
    expect(fill("", "", "Shah Alam, Selangor")).toEqual({ city: "Shah Alam", country: "MY" });
    expect(fill("shah alam", "", "Shah Alam, Selangor"), "the same city: its country").toEqual({ city: "shah alam", country: "MY" });
    expect(fill("Klang", "", "Singapore"), "never Klang, Singapore").toEqual({ city: "Klang", country: "" });
    expect(fill("", "MY", "Tampa, Florida"), "never Tampa, Malaysia").toEqual({ city: "", country: "MY" });
    expect(fill("", "MY", "Kuching, Sarawak")).toEqual({ city: "Kuching", country: "MY" });
    expect(fill("Ipoh", "MY", "")).toEqual({ city: "Ipoh", country: "MY" });
    expect(placeIfEmpty({ city: "Atlanta", country: "US" }, "Atlanta, Georgia").says, "beside the United States").toEqual({ city: "Atlanta", country: "US" });
  });
});
