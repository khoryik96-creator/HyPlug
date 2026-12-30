import { describe, expect, it } from "vitest";

import type { HelpTopic } from "./help";
import { howToFor, howToMatches } from "./howTo";
import { HELP_TOPICS } from "./topics";

/** The headings of the parts sent, from the topics the ids name. */
const headings = (q: string, topics: readonly HelpTopic[] = HELP_TOPICS) => (howToFor(q, topics) ?? []).map((t) => {
  const topic = topics.find((x) => x.id === t.id);
  return t.parts.map((i) => topic?.sections[i]?.heading ?? "");
});
const first = (q: string) => headings(q)[0]?.[0];
const size = (q: string) => howToMatches(q).flatMap(({ topic, parts }) => parts.map((i) => topic.sections[i]))
  .reduce((n, s) => n + (s ? s.heading.length + s.points.join("").length : 0), 0);

const QUESTIONS = [
  "what is the bola icon beside the name?", "How do I add my email signature?", "Can I export my candidates?",
  "how to merge duplicate candidates", "how does the forecast work?", "what can Bola do?", "where is the audit log page?",
  "how do I upload a resume", "how do I export to excel", "how do I invite my team and set their roles and access",
];

describe("the Help sent with a how-to question", () => {
  it("is the orb's part first when asked about the Bola icon beside a name", () => {
    expect(howToFor("what is the bola icon beside the name?")?.[0]?.id).toBe("bola");
    expect(first("what is the bola icon beside the name?")).toBe("The Bola icon beside a name or file");
    expect(first("what is that purple round thing beside the file?")).toBe("The Bola icon beside a name or file");
  });

  it("finds the orb when one of the words is not in its topic, as a recruiter asked it", () => {
    for (const q of ["what is the new bola indicator on CV and candidate profile name", "what is the new bola indicator on the cv"]) {
      expect(first(q), q).toBe("The Bola icon beside a name or file");
    }
    // Most of the words, the rare ones counting most, when no topic has every one ("logo", "dashboard").
    expect(first("what is the purple orb next to the company logo")).toBe("The Bola icon beside a name or file");
    expect(headings("what is the red dot on the bola ball on the dashboard").flat()).toContain("Bola's ball");
  });

  it("finds how to pitch a candidate to a company that is hiring (1.283.0)", () => {
    for (const q of ["how do I pitch a candidate to a client?", "how does pitching work?", "how do I pitch Dana Lim to companies?", "how to pitch candidates to leads"]) {
      expect(first(q), q).toBe("Pitching to companies that are hiring");
    }
  });

  it("finds how to write a note, reply to one, and who is told (1.305.0)", () => {
    for (const q of ["how do I reply to a note?", "where do I reply to a colleague's note?", "how do I answer a note on a company?", "macam mana nak balas nota?"]) {
      expect(howToFor(q)?.[0]?.id, q).toBe("notes");
      expect(first(q), q).toBe("Reply to a note");
    }
    expect(first("how do I add a note?")).toBe("Add a note");
    expect(first("how do I make a note private?")).toBe("Add a note");
    expect(headings("how do I reply to a note and who is told?")[0]).toEqual(["Who is told of a reply", "Reply to a note"]);
    for (const q of ["how do I reply to an email?", "how do I reply to a candidate?"]) expect(howToFor(q)?.map((t) => t.id), q).toContain("emails");
  });

  it("finds how to write to a candidate about a job without naming the client (1.306.0)", () => {
    for (const q of ["how do I whatsapp a candidate about a job?", "how do I reach out to a candidate for a job?", "how do I message a candidate about a job without naming the client?", "how do I introduce a role to a candidate?"]) {
      expect(headings(q)[0]?.[0], q).toBe("WhatsApp a candidate about a job");
    }
    expect(headings("how do I send the jd by whatsapp?")[0]?.[0]).toBe("Send a WhatsApp message");
    for (const [q, id] of [["how do I publish a job?", "jobs-pipeline"], ["how do I change someone's role?", "team-roles"]] as const) expect(howToFor(q)?.map((t) => t.id), q).toEqual([id]);
  });

  it("finds things on the screen by any of the words people use for them", () => {
    for (const word of ["icon", "indicator", "dot", "orb", "ball", "bubble", "marker", "handle"]) {
      expect(headings(`what is the bola ${word} beside the name?`)[0], word).toContain("The Bola icon beside a name or file");
    }
    expect(first("what does the badge beside the name mean?")).toBe("A candidate's banner");
  });

  it("knows the words people use for what Help calls otherwise", () => {
    expect(howToFor("how do I upload a resume")?.map((t) => t.id)).toContain("add-candidates");
    expect(howToFor("how do I export to excel")?.[0]?.id).toBe("exports");
    expect(howToFor("how do I set up 2fa")?.[0]?.id).toBe("your-account");
    expect(first("how do I create a new job?")).toBe("Add a job");
    expect(first("how do I create a company?")).toBe("Companies");
    expect(headings("how do I turn off Bola?")[0]).toContain("Bola's ball");
  });

  it("sends only topic ids and part numbers, at most 3 topics of 2 parts, in about 4,500 characters", () => {
    for (const q of QUESTIONS) {
      const sent = howToFor(q);
      expect(sent, q).toBeDefined();
      if (!sent) continue;
      expect(sent.length).toBeLessThanOrEqual(3);
      expect(size(q), q).toBeLessThanOrEqual(4500);
      for (const t of sent) {
        expect(Object.keys(t).sort()).toEqual(["id", "parts"]);
        expect(t.id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
        expect(t.parts.length).toBeGreaterThan(0);
        expect(t.parts.length).toBeLessThanOrEqual(2);
        for (const i of t.parts) expect(Number.isInteger(i) && i >= 0 && i <= 39).toBe(true);
      }
    }
  });

  it("keeps to the budget, always sending the best topic's first part", () => {
    const long = (n: number): HelpTopic => ({ id: `t${String(n)}`, title: `Export ${String(n)}`, summary: "export", words: "export", links: [],
      sections: [1, 2].map((i) => ({ heading: `Export part ${String(i)}`, points: Array.from({ length: 8 }, () => `Export ${"x".repeat(590)}`) })) });
    const topics = [long(1), long(2), long(3)];
    expect(headings("how do I export", topics)).toEqual([["Export part 1"]]);
  });

  it("names topics this role cannot read too: HyPlug decides from the role", () => {
    const [exports] = howToFor("Can I export my candidates?") ?? [];
    expect(exports?.id).toBe("exports");
    expect(exports?.parts).toContain(1); // Candidates, companies and contacts: needs candidates:export
    expect(headings("how do I invite a teammate?").flat()).toContain("Invite your team");
  });

  it("goes to every topic, not only what this user may see", () => {
    expect(HELP_TOPICS.find((t) => t.id === "forecast")?.needs).toEqual(["reports:read", "reports.settings:manage", "reports.forecast:read"]);
    expect(howToFor("how does the forecast work?")?.[0]?.id).toBe("forecast");
  });
});
