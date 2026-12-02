import { describe, expect, it } from "vitest";

import { PART_LIMITS, partsOf } from "./callParts";

const sentence = (n: number) => `Point ${String(n)} of the call is about the role, the team and why the move makes sense now.`;

describe("a long call sorted a part at a time", () => {
  it("keeps a short text whole", () => {
    expect(partsOf("  No growth since the merger.  ", PART_LIMITS.notes)).toEqual(["No growth since the merger."]);
    expect(partsOf("   ", PART_LIMITS.notes)).toEqual([]);
  });

  it("cuts a long one between sentences, each part a stretch of it under the server's limits", () => {
    const text = Array.from({ length: 2000 }, (_, i) => sentence(i)).join(" "); // about 190,000 characters
    const parts = partsOf(text, PART_LIMITS.call);
    expect(parts.length).toBeGreaterThan(4);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(PART_LIMITS.call.chars);
      expect(text.includes(p), "a stretch of the text, so it can leave the box once sorted").toBe(true);
      expect(p.endsWith("."), "cut after a sentence").toBe(true);
    }
    expect(parts.join(" ")).toBe(text); // nothing lost
  });

  it("puts a question a part would end on with the next part, where its answer is", () => {
    const filler = Array.from({ length: 6 }, (_, i) => sentence(i)).join(" ");
    const text = `${filler} What is your notice period? One month, negotiable.`;
    const limit = { chars: filler.length + 10, numbers: 1000 };
    const parts = partsOf(text, limit);
    expect(parts[parts.length - 1]).toBe("What is your notice period? One month, negotiable.");
  });

  it("cuts by the numbers too: the AI is sent no more than it may hide", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Pay ${String(i)} was RM 8,${String(100 + i)} and 2 months bonus.`).join(" ");
    const parts = partsOf(text, { chars: 100000, numbers: 30 });
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.match(/\d[\d,.]*/g)?.length ?? 0).toBeLessThanOrEqual(30);
  });
});
