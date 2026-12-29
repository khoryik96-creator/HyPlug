// Who is asked for in the contact form's LinkedIn search (contactPeople.ts):
// the words of a headline, and the nearest name first.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { headlineWords, nearestFirst } from "./contactPeople";

// Made-up people and companies.
const person = (slug: string, name: string) => ({ url: `https://www.linkedin.com/in/${slug}`, name, title: "HR Manager at Northwind Trading", location: "Kuala Lumpur" });

describe("the people asked for", () => {
  // As the companion matches a word in a headline (extension/linkedin-companion/reader.js, readHRSearch).
  const given = (words: string, headline: string) => words.split(",").some((w) =>
    new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?:$|[^a-z0-9])`, "i").test(headline));

  it.each([
    "HR Manager", "Talent Acquisition | Employer Branding", "Head of People, Northwind", "Accounts Executive", "Building teams at Bluewater", "Chartered Accountant (ACCA)",
    "Software Engineer - Payments", "Recruiter • Tech & Digital", "Customer Success for retail", "CHRO", "人力资源经理", "招聘专员", "人事主管", "首席执行官", "Pengurus Sumber Manusia di Northwind",
    "--", "Geologist, Northwind", "Procurement", "Supply Chain", "Payroll", "Total Rewards", "Customer Success", "Corporate Communications", "CEO", "General Counsel", "Accounts Payable", "Compliance",
  ])("a headline such as “%s” is not left out", (headline) => {
    expect(given(headlineWords("Northwind Trading Sdn Bhd [MY]"), headline)).toBe(true);
  });

  it("asks no more words than the companion takes; the first forty, blanked in a failed page's sample, are none of LinkedIn's own", () => {
    const words = headlineWords(`${"Contoh Logistik Antarabangsa ".repeat(12)}Berhad`);
    expect(words.length).toBeLessThanOrEqual(800);
    expect(words).toContain("contoh");
    expect(words.split(",").some((w) => !w.trim())).toBe(false);
    const { words: linkedins } = JSON.parse(readFileSync(join(process.cwd(), "../backend/internal/modules/companion/samplewords.json"), "utf8")) as { words: string[] };
    expect(linkedins).toContain("people");
    expect(words.split(",").slice(0, 40).filter((w) => w.length < 4 || linkedins.some((own) => own.includes(w)))).toEqual([]);
  });

  it("the nearest name comes first, whatever its accents, and nobody is left out", () => {
    const list = [person("a", "Nordana Aziz"), person("b", "Lim Wei"), person("d", "Farah Aziz"), person("c", "Dána Lim")];
    expect(nearestFirst(list, "dana lim").map((p) => p.name)).toEqual(["Dána Lim", "Lim Wei", "Nordana Aziz", "Farah Aziz"]);
    expect(nearestFirst(list, "talent acquisition")).toEqual(list); // a job title typed: as LinkedIn has them
  });
});
