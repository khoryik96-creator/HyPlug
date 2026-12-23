import { describe, expect, it } from "vitest";

import { companyExtrasFilled, countryIn } from "./CompanyExtras";

describe("company extras", () => {
  it("guesses the country a place names, a closing code only when it is a country's (review of 1.164.0)", () => {
    expect(countryIn("Petaling Jaya, Selangor")).toBe("MY");
    expect(countryIn("Marina Bay, Singapore")).toBe("SG");
    expect(countryIn("Remote, SG")).toBe("SG");
    expect(countryIn("Kuala Lumpur, KL"), "a place's own name wins over a code that is no country's").toBe("MY");
    expect(countryIn("Austin, TX"), "a state is no country").toBe("");
    expect(countryIn("Indiana"), "a US state by name is the United States, not India (1.240.0)").toBe("US");
    expect(countryIn("Tampa, Florida"), "as LinkedIn writes a US company's headquarters").toBe("US");
    expect(countryIn("Tbilisi, Georgia"), "Georgia is a country too").toBe("");
    expect(countryIn("Ipoh, Perak"), "every Malaysian state names Malaysia").toBe("MY");
    expect(countryIn("Kuching, Sarawak")).toBe("MY");
    expect(countryIn("Seremban, Negeri Sembilan")).toBe("MY");
    expect(countryIn("Seremban, Negri Sembilan"), "spelt either way").toBe("MY");
    expect(countryIn("George Town, Pinang")).toBe("MY");
    expect(countryIn("Kota Kinabalu"), "a main city written alone").toBe("MY");
    expect(countryIn("Ipoh")).toBe("MY");
    expect(countryIn("George Town")).toBe("MY");
    expect(countryIn("Shah Alam")).toBe("MY");
  });

  it("names another country, or a US state, before a Malaysian city's name found elsewhere too (1.240.0)", () => {
    expect(countryIn("Georgetown, Texas")).toBe("US");
    expect(countryIn("Georgetown, Kentucky, United States")).toBe("US");
    expect(countryIn("George Town, Tasmania, Australia")).toBe("AU");
    expect(countryIn("George Town, Cayman Islands"), "not Malaysia").toBe("KY");
    expect(countryIn("Butterworth, Eastern Cape")).toBe("");
    expect(countryIn("Taiping, Taichung")).toBe("");
    expect(countryIn("Georgetown, TX"), "not Malaysia").toBe("");
    expect(countryIn("George Town, Pinang")).toBe("MY");
    expect(countryIn("Butterworth, Penang")).toBe("MY");
    expect(countryIn(null)).toBe("");
  });

  it("names any country a place ends in, by its usual names", () => {
    for (const [place, code] of [["Jeddah, Makkah, Saudi Arabia", "SA"], ["Kuwait City, Kuwait", "KW"], ["Istanbul, Türkiye", "TR"], ["Cairo, Egypt", "EG"],
      ["Prague, Czech Republic", "CZ"], ["Belfast, Northern Ireland", "GB"], ["Nairobi, Kenya", "KE"], ["Qatar", "QA"], ["London, Ontario, Canada", "CA"]] as const) {
      expect(countryIn(place), place).toBe(code);
    }
    expect(countryIn("Atlanta, Georgia"), "a US state too").toBe("");
  });

  it("says whether every mandatory field is filled in", () => {
    expect(companyExtrasFilled({ text: {} }, [])).toBe(true);
    expect(companyExtrasFilled({ text: { country: " " } }, ["country"])).toBe(false);
    expect(companyExtrasFilled({ text: { country: "MY" } }, ["country", "industry"])).toBe(false);
    expect(companyExtrasFilled({ text: { country: "MY" }, industry: { ids: ["ind_1"] } as never }, ["country", "industry"])).toBe(true);
  });
});
