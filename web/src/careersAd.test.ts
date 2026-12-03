import { describe, expect, it } from "vitest";

import { adPreview, adSections } from "./careersAd";

// The text the blind rewrite writes (jobs/rewrite_domain.go): plain headings, "• " bullets, a "Tech stack:" line.
const blind = [
  "About our client",
  "A major global financial services organisation with a hub in Kuala Lumpur.",
  "",
  "You will join a growing international database team.",
  "",
  "Tech stack: Sybase ASE, Sybase IQ, T-SQL, Unix",
  "",
  "What you will do",
  "• Administer Sybase ASE and IQ databases",
  "• Tune SQL queries and indexes",
  "",
  "What you need to succeed",
  "• 8+ years with Sybase ASE",
  "",
  "Why join us",
  "• A regional technical centre that is growing",
].join("\n");

describe("a job ad in sections", () => {
  it("makes a box per heading the rewrite writes, and the tech stack into skills", () => {
    const { skills, sections } = adSections(blind);
    expect(skills).toEqual(["Sybase ASE", "Sybase IQ", "T-SQL", "Unix"]);
    expect(sections.map((s) => s.heading)).toEqual(["About our client", "What you will do", "What you need to succeed", "Why join us"]);
    expect(sections[0]?.blocks).toEqual([
      { kind: "paragraph", lines: ["A major global financial services organisation with a hub in Kuala Lumpur."] },
      { kind: "paragraph", lines: ["You will join a growing international database team."] },
    ]);
    expect(sections[1]?.blocks).toEqual([{ kind: "bullets", items: ["Administer Sybase ASE and IQ databases", "Tune SQL queries and indexes"] }]);
  });

  it("reads markdown and bold headings, a heading ending in a colon before a list, and text before any heading", () => {
    const { skills, sections } = adSections([
      "We are hiring for a growing team.",
      "## Responsibilities",
      "- Month-end close",
      "**Requirements**",
      "* ACCA or CPA",
      "Perks you get:",
      "- Hybrid work",
    ].join("\n"));
    expect(skills).toEqual([]);
    expect(sections.map((s) => s.heading)).toEqual([null, "Responsibilities", "Requirements", "Perks you get"]);
    expect(sections[3]?.blocks).toEqual([{ kind: "bullets", items: ["Hybrid work"] }]);
  });

  it("shows a skills heading's short items as skills, and keeps long ones as a list", () => {
    expect(adSections("Skills and tools\n- Python\n- SQL\n\nThe role\nBuild pipelines.").skills).toEqual(["Python", "SQL"]);
    const long = adSections("Key skills\n- Able to lead a team of twelve through a full SAP rollout.\n- SQL");
    expect(long.skills).toEqual([]);
    expect(long.sections.map((s) => s.heading)).toEqual(["Key skills"]);
  });

  it("keeps a point that ends in a colon before more points as a point, not a heading", () => {
    const { sections } = adSections("What you will do\n• Key skills:\n• Java\n• SQL");
    expect(sections).toEqual([{ heading: "What you will do", blocks: [{ kind: "bullets", items: ["Key skills:", "Java", "SQL"] }] }]);
  });

  it("leaves a sentence that merely ends in a colon as text, and drops empty headings", () => {
    const { sections } = adSections("The role\nYou will report to the CFO and work with:\nfinance and IT.\n\nNice to have\n");
    expect(sections).toEqual([{ heading: "The role", blocks: [{ kind: "paragraph", lines: ["You will report to the CFO and work with:", "finance and IT."] }] }]);
  });

  it("previews an ad by its first paragraph, without the bold marks", () => {
    expect(adPreview(blind)).toBe("A major global financial services organisation with a hub in Kuala Lumpur.");
    expect(adPreview("What you will do\n- **Lead** the close")).toBe("Lead the close");
    expect(adPreview("")).toBe("");
  });
});
