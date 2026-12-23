import { describe, expect, it } from "vitest";

import { foundWords, isPastedBlock } from "./benefitsIntent";

const BENEFITS = "Annual leave: 18 days\nMedical: RM 2,000 a year\nDental and optical covered\nCompany laptop";

describe("a client's benefits pasted into Bola", () => {
  it("holds a long paste beside the box, and types a few words in as usual", () => {
    expect(isPastedBlock(BENEFITS)).toBe(true);
    expect(isPastedBlock("x".repeat(300))).toBe(true);
    expect(isPastedBlock("Dana Lim")).toBe(false);
    expect(isPastedBlock("is she a fit for the finance job?")).toBe(false);
  });

  it("says how much it found", () => {
    expect(foundWords({ found: 9, items: 18 }, "Northwind Trading Sdn Bhd")).toBe("Found 9 of 18 items for Northwind Trading Sdn Bhd");
    expect(foundWords({ found: 0, items: 18 }, "Northwind")).toBe("Found nothing to fill for Northwind");
  });
});
