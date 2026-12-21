import { describe, expect, it } from "vitest";

import type { HelpTopic } from "./help";
import { howToFor } from "./howTo";
import { HELP_TOPICS } from "./topics";

const size = (sent: NonNullable<ReturnType<typeof howToFor>>) =>
  sent.flatMap((t) => t.parts).reduce((n, p) => n + p.heading.length + p.points.join("").length, 0);

const QUESTIONS = [
  "what is the bola icon beside the name?", "How do I add my email signature?", "Can I export my candidates?",
  "how to merge duplicate candidates", "how does the forecast work?", "what can Bola do?", "where is the audit log page?",
  "how do I upload a resume", "how do I export to excel", "how do I invite my team and set their roles and access",
];

describe("the Help sent with a how-to question", () => {
  it("is the orb's part first when asked about the Bola icon beside a name", () => {
    const [first] = howToFor("what is the bola icon beside the name?") ?? [];
    expect(first?.id).toBe("bola");
    expect(first?.parts[0]?.heading).toBe("The Bola icon beside a name or file");
    expect(first?.parts[0]?.points.join(" ")).toContain("drag it onto Bola's ball, or into the open chat");
    const [screen] = howToFor("what is that purple round thing beside the file?") ?? [];
    expect(screen?.parts[0]?.heading).toBe("The Bola icon beside a name or file");
  });

  it("finds the orb when one of the words is not in its topic, as a recruiter asked it", () => {
    for (const q of ["what is the new bola indicator on CV and candidate profile name", "what is the new bola indicator on the cv"]) {
      const [first] = howToFor(q) ?? [];
      expect(first?.parts[0]?.heading, q).toBe("The Bola icon beside a name or file");
    }
    // Most of the words, the rare ones counting most, when no topic has every one ("logo", "dashboard").
    expect(howToFor("what is the purple orb next to the company logo")?.[0]?.parts[0]?.heading).toBe("The Bola icon beside a name or file");
    expect(howToFor("what is the red dot on the bola ball on the dashboard")?.flatMap((t) => t.parts.map((p) => p.heading))).toContain("Bola's ball");
  });

  it("finds things on the screen by any of the words people use for them", () => {
    for (const word of ["icon", "indicator", "dot", "orb", "ball", "bubble", "marker", "handle"]) {
      const sent = howToFor(`what is the bola ${word} beside the name?`);
      expect(sent?.[0]?.parts.map((p) => p.heading), word).toContain("The Bola icon beside a name or file");
    }
    expect(howToFor("what does the badge beside the name mean?")?.[0]?.parts[0]?.heading).toBe("A candidate's banner");
  });

  it("knows the words people use for what Help calls otherwise", () => {
    expect(howToFor("how do I upload a resume")?.map((t) => t.id)).toContain("add-candidates");
    expect(howToFor("how do I export to excel")?.[0]?.id).toBe("exports");
    expect(howToFor("how do I set up 2fa")?.[0]?.id).toBe("your-account");
  });

  it("sends at most 3 topics of 2 parts, in about 4,500 characters, within the contract's limits", () => {
    for (const q of QUESTIONS) {
      const sent = howToFor(q);
      expect(sent, q).toBeDefined();
      if (!sent) continue;
      expect(sent.length).toBeLessThanOrEqual(3);
      expect(size(sent), q).toBeLessThanOrEqual(4500);
      for (const t of sent) {
        expect(t.id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
        expect(t.title.length).toBeLessThanOrEqual(80);
        expect(t.parts.length).toBeGreaterThan(0);
        expect(t.parts.length).toBeLessThanOrEqual(2);
        expect(t.needs?.length ?? 0).toBeLessThanOrEqual(12);
        for (const p of t.parts) {
          expect(p.heading.length).toBeLessThanOrEqual(80);
          expect(p.points.length).toBeGreaterThan(0);
          expect(p.points.length).toBeLessThanOrEqual(8);
          for (const point of p.points) expect(point.length).toBeLessThanOrEqual(600);
          expect(p).not.toHaveProperty("links");
        }
        expect(t).not.toHaveProperty("links");
      }
    }
  });

  it("keeps to the budget, always sending the best topic's first part", () => {
    const long = (n: number): HelpTopic => ({ id: `t${String(n)}`, title: `Export ${String(n)}`, summary: "export", words: "export", links: [],
      sections: [1, 2].map((i) => ({ heading: `Export part ${String(i)}`, points: Array.from({ length: 8 }, () => `Export ${"x".repeat(590)}`) })) });
    const sent = howToFor("how do I export", [long(1), long(2), long(3)]);
    expect(sent?.[0]?.parts[0]?.heading).toBe("Export part 1");
    expect(sent?.flatMap((t) => t.parts)).toHaveLength(1);
  });

  it("sends topics this role cannot read too, each with what it and its parts need, kept apart", () => {
    const [exports] = howToFor("Can I export my candidates?") ?? [];
    expect(exports?.id).toBe("exports");
    expect(exports?.needs).toContain("candidates:export");
    const team = howToFor("how do I invite a teammate?")?.find((t) => t.id === "team-roles");
    expect(team?.needs, "the topic needs nothing").toBeUndefined();
    expect(team?.parts.find((p) => p.heading === "Invite your team")?.needs).toEqual(["identity.team:manage"]);
  });

  it("goes to every topic, not only what this user may see", () => {
    expect(HELP_TOPICS.some((t) => t.id === "forecast")).toBe(true);
    expect(howToFor("how does the forecast work?")?.[0]?.needs).toEqual(["reports:read", "reports.settings:manage", "reports.forecast:read"]);
  });
});
