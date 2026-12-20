import { describe, expect, it } from "vitest";

import { companyExtrasFilled, countryIn } from "./CompanyExtras";

describe("company extras", () => {
  it("guesses the country a place names, a closing code only when it is a country's (review of 1.164.0)", () => {
    expect(countryIn("Petaling Jaya, Selangor")).toBe("MY");
    expect(countryIn("Marina Bay, Singapore")).toBe("SG");
    expect(countryIn("Remote, SG")).toBe("SG");
    expect(countryIn("Kuala Lumpur, KL"), "a place's own name wins over a code that is no country's").toBe("MY");
    expect(countryIn("Austin, TX"), "a state is no country").toBe("");
    expect(countryIn("Indiana"), "a US state by name is the United States, not India (1.236.0)").toBe("US");
    expect(countryIn("Tampa, Florida"), "as LinkedIn writes a US company's headquarters").toBe("US");
    expect(countryIn("Tbilisi, Georgia"), "Georgia is a country too").toBe("");
    expect(countryIn("Ipoh, Perak"), "every Malaysian state names Malaysia").toBe("MY");
    expect(countryIn("Kuching, Sarawak")).toBe("MY");
    expect(countryIn("Seremban, Negeri Sembilan")).toBe("MY");
    expect(countryIn("Seremban, Negri Sembilan"), "spelt either way").toBe("MY");
    expect(countryIn("George Town, Pinang")).toBe("MY");
    expect(countryIn("Kota Kinabalu"), "a main city written alone").toBe("MY");
    expect(countryIn(null)).toBe("");
  });

  it("says whether every mandatory field is filled in", () => {
    expect(companyExtrasFilled({ text: {} }, [])).toBe(true);
    expect(companyExtrasFilled({ text: { country: " " } }, ["country"])).toBe(false);
    expect(companyExtrasFilled({ text: { country: "MY" } }, ["country", "industry"])).toBe(false);
    expect(companyExtrasFilled({ text: { country: "MY" }, industry: { ids: ["ind_1"] } as never }, ["country", "industry"])).toBe(true);
  });
});
