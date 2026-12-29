import { describe, expect, it } from "vitest";

import { nameParts, peopleSearch, peopleSearchUrl } from "./contactLinkedin";

const keywords = (url: string) => new URL(url).searchParams.get("keywords");

describe("LinkedIn people search for a contact", () => {
  it("searches LinkedIn's people for the name alone", () => {
    expect(peopleSearchUrl("Dana", "Lim")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim");
  });

  it("adds the company's name, without its legal suffix", () => {
    expect(keywords(peopleSearchUrl("Dana", "Lim", "Northwind Trading"))).toBe("Dana Lim Northwind Trading");
    expect(keywords(peopleSearchUrl("Dana", "Lim", "Northwind Trading Sdn. Bhd."))).toBe("Dana Lim Northwind Trading");
  });

  it("trims blanks, and searches a first or last name typed alone", () => {
    expect(keywords(peopleSearchUrl("  Dana ", "   ", "  Northwind   Trading "))).toBe("Dana Northwind Trading");
    expect(keywords(peopleSearchUrl("", "Lim", ""))).toBe("Lim");
  });

  it("offers no search before a name is typed, even with a company", () => {
    expect(peopleSearchUrl("", "", "Northwind Trading")).toBe("");
    expect(peopleSearchUrl("  ", " ")).toBe("");
  });

  it("encodes accents, ampersands and other special characters", () => {
    const url = peopleSearchUrl("José", "O'Neil-Ng", "Smith & Co #1?");
    expect(url).toBe("https://www.linkedin.com/search/results/people/?keywords=Jos%C3%A9+O%27Neil-Ng+Smith+%26+Co+%231%3F");
    expect(keywords(url)).toBe("José O'Neil-Ng Smith & Co #1?");
  });

  it("searches what was typed in the search bar, adding the company only when not typed already", () => {
    expect(keywords(peopleSearch("  Dana   Lim Mei Ling ", "Northwind Trading Sdn Bhd"))).toBe("Dana Lim Mei Ling Northwind Trading");
    expect(keywords(peopleSearch("Dana Lim northwind trading", "Northwind Trading Sdn Bhd"))).toBe("Dana Lim northwind trading");
    expect(keywords(peopleSearch("Dana Northwinds", "Northwind"))).toBe("Dana Northwinds Northwind");
    expect(peopleSearch("   ", "Northwind")).toBe("");
  });
});

describe("a name as LinkedIn shows it, in the First and Last name boxes", () => {
  it.each([
    ["Farah binti Aziz", "Farah binti", "Aziz"],
    ["  Dana   Lim ", "Dana", "Lim"],
    ["Dana", "Dana", ""],
    ["Dana Lim, ACCA", "Dana", "Lim"],
    ["Dana Lim, MBA, SHRM-SCP", "Dana", "Lim"],
    ["Dana Lim Mei Ling MBA", "Dana Lim Mei", "Ling"],
    ["Dana Lim (CHRP)", "Dana", "Lim"],
    ["Dana Lim Ph.D. PMP", "Dana", "Lim"],
    ["Dana Lim (She/Her)", "Dana", "Lim"],
    ["Dana Lim | Talent Acquisition", "Dana", "Lim"],
    ["Dana Lim - We are hiring", "Dana", "Lim"],
    ["🌟 Dana Lim 🌟 MBA", "Dana", "Lim"],
    ["Dana, CPA", "Dana", ""],
    // Kept: a family name in capitals, a double name, a name in brackets, a title people are addressed by.
    ["Mei Ling LIM", "Mei Ling", "LIM"],
    ["DANA LIM", "DANA", "LIM"],
    ["Wei MA", "Wei", "MA"],
    ["Ana O'Neil-Ng", "Ana", "O'Neil-Ng"],
    ["Lim Mei Ling (Dana)", "Lim Mei Ling", "(Dana)"],
    ["Lim Mei Ling @ Dana", "Lim Mei Ling @", "Dana"],
    ["Dato' Arif Rahman", "Dato' Arif", "Rahman"],
    ["Lim, Dana", "Lim", "Dana"],
    ["林美玲", "林美玲", ""],
    ["", "", ""],
  ])("“%s” is “%s” and “%s”", (full, firstName, lastName) => {
    expect(nameParts(full)).toEqual({ firstName, lastName });
  });
});
