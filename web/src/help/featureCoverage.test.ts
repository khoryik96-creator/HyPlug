import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { FEATURE_HELP, featureKey } from "./featureCoverage";
import { HELP_TOPICS } from "./topics";

const headings = readFileSync(join(process.cwd(), "..", "docs", "features.md"), "utf8")
  .split("\n").filter((l) => l.startsWith("## ")).map(featureKey);

describe("Help covers HyPlug's features", () => {
  it("reads a heading as the map keys it", () => {
    expect(featureKey("## 3.5 AI assistant sidebar ✅ (off until an AI provider is set up)")).toBe("AI assistant sidebar");
    expect(featureKey("## 1, 2. Companies and contacts")).toBe("Companies and contacts");
    expect(featureKey("## Audit log and who was shown a salary 🟡 (1.45.0)")).toBe("Audit log and who was shown a salary");
    expect(featureKey("## Booking links (a small Calendly of our own) ✅")).toBe("Booking links (a small Calendly of our own)");
  });

  it("maps every part of docs/features.md to its Help topics, or says why none", () => {
    const unmapped = headings.filter((h) => !(h in FEATURE_HELP));
    expect(unmapped, "add these to FEATURE_HELP (featureCoverage.ts)").toEqual([]);
    const stale = Object.keys(FEATURE_HELP).filter((k) => !headings.includes(k));
    expect(stale, "no longer headings of docs/features.md").toEqual([]);
  });

  it("names only topics that exist", () => {
    const ids = new Set(HELP_TOPICS.map((t) => t.id));
    for (const [heading, covered] of Object.entries(FEATURE_HELP)) {
      if ("none" in covered) { expect(covered.none.length, heading).toBeGreaterThan(0); continue; }
      expect(covered.length, heading).toBeGreaterThan(0);
      for (const id of covered) expect(ids.has(id), `${heading} → ${id}`).toBe(true);
    }
  });
});
