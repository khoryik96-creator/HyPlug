import { describe, expect, it } from "vitest";

import { type Filled, filledIn, nameParts, peopleSearch, peopleSearchUrl, type ProfileBoxes } from "./contactLinkedin";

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

  it("LinkedIn is not asked for the company's country as HyPlug writes it", () => {
    expect(peopleSearch("Dana Lim", "Northwind Trading Sdn. Bhd. [MY]")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim+Northwind+Trading");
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
    // One name alone: what follows it is no last name, unless it is one.
    ["Nakula | HR Business Partner", "Nakula", ""],
    ["Nakula - Recruiter", "Nakula", ""],
    ["Nakula – We are hiring", "Nakula", ""],
    ["Mira, HR Manager", "Mira", ""],
    ["Farah, Talent Acquisition", "Farah", ""],
    ["Farah, Open to work", "Farah", ""],
    ["林美玲 | HR", "林美玲", ""],
    ["林美玲｜人力资源", "林美玲", ""],
    ["LIM, Dana Mei, ACCA", "LIM Dana", "Mei"],
    ["Dana 🌟", "Dana", ""],
    // A note in brackets, or behind a slash or a "#".
    ["Dana Lim (Open to work)", "Dana", "Lim"],
    ["Dana Lim [We are hiring]", "Dana", "Lim"],
    ["Dana (HR) Lim", "Dana", "Lim"],
    ["Dana Lim / Recruiter", "Dana", "Lim"],
    ["Dana Lim #opentowork", "Dana", "Lim"],
    ["Ravi a / l Kumar", "Ravi a / l", "Kumar"],
    ["(Dana Lim)", "Dana", "Lim"],
    ["To, Johnnie", "To", "Johnnie"],
    // The name in our letters, beside one in others, stays.
    ["林美玲 (Dana Lim)", "林美玲 Dana", "Lim"],
    ["美玲 林 (Dana Lim)", "美玲 林 Dana", "Lim"],
    ["林美玲 | Dana Lim", "林美玲 Dana", "Lim"],
    ["林美玲 (HR Manager) - Dana", "林美玲", "Dana"],
    ["林美玲 (Open to work), ACCA", "林美玲", ""],
    ["林美玲 (She/Her)", "林美玲", ""],
  ])("“%s” is “%s” and “%s”", (full, firstName, lastName) => {
    expect(nameParts(full)).toEqual({ firstName, lastName });
  });
});

describe("the name and title boxes a profile fills in", () => {
  const none = { firstName: "", lastName: "", title: "" };
  const mei = { firstName: "Dana Lim Mei", lastName: "Ling", title: "Talent Lead" };
  const farah = { firstName: "Farah", lastName: "Aziz", title: "Recruiter" }, dana = { firstName: "Dana", lastName: "Aziz", title: "" };
  /** The boxes after these profiles, one after the other, over what was typed. */
  const after = (typed: Partial<ProfileBoxes>, ...profiles: ProfileBoxes[]) => {
    let boxes: ProfileBoxes = { ...none, ...typed }, filled: Filled | undefined;
    for (const p of profiles) ({ boxes, filled } = filledIn(boxes, p, filled));
    return [boxes.firstName, boxes.lastName, boxes.title];
  };

  it.each<[string, Partial<ProfileBoxes>, string[]]>([
    ["nothing typed", {}, ["Dana Lim Mei", "Ling", "Talent Lead"]],
    ["a first name typed: the rest of the name goes beside it", { firstName: "dana" }, ["dana", "Lim Mei Ling", "Talent Lead"]],
    ["a last name typed", { lastName: "Mei Ling" }, ["Dana Lim", "Mei Ling", "Talent Lead"]],
    ["the surname typed, which stands in the middle", { lastName: "Lim" }, ["Dana Mei Ling", "Lim", "Talent Lead"]],
    ["the given names typed, around it", { firstName: "Dana Mei Ling" }, ["Dana Mei Ling", "Lim", "Talent Lead"]],
    ["typed with an accent", { firstName: "Dána" }, ["Dána", "Lim Mei Ling", "Talent Lead"]],
    ["the whole name typed as the first", { firstName: "Dana Lim Mei Ling" }, ["Dana Lim Mei Ling", "", "Talent Lead"]],
    ["another spelling typed", { firstName: "Dayna" }, ["Dayna", "Ling", "Talent Lead"]],
    ["both typed, and a title", { firstName: "Dana", lastName: "Lim", title: "Head of HR" }, ["Dana", "Lim", "Head of HR"]],
  ])("%s", (_, typed, boxes) => {
    expect(after(typed, mei)).toEqual(boxes);
    expect(after(typed, mei, mei), "read again (picked, then their profile)").toEqual(boxes);
  });

  it.each<[string, Partial<ProfileBoxes>, ProfileBoxes[], string[]]>([
    ["nothing typed: all of the first one's goes", {}, [farah, mei], ["Dana Lim Mei", "Ling", "Talent Lead"]],
    ["the first name typed is hers too: the rest of the first one's name goes", { firstName: "Dana" }, [mei, dana], ["Dana", "Aziz", ""]],
    ["it was the first one's alone: it goes with them", { firstName: "Dana" }, [mei, farah], ["Farah", "Aziz", "Recruiter"]],
    ["so does a surname", { firstName: "Dana", lastName: "Lim" }, [mei, dana], ["Dana", "Aziz", ""]],
    ["a spelling of neither stays", { firstName: "Dayna" }, [mei, dana], ["Dayna", "Aziz", ""]],
    ["a title typed stays", { title: "Head of HR" }, [mei, farah], ["Farah", "Aziz", "Head of HR"]],
    ["back to the first one", { firstName: "Dana" }, [mei, dana, mei], ["Dana", "Lim Mei Ling", "Talent Lead"]],
  ])("another person after the first: %s", (_, typed, profiles, boxes) => {
    expect(after(typed, ...profiles)).toEqual(boxes);
  });
});
