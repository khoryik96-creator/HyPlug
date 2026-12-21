import { describe, expect, it } from "vitest";

import { asksForBenefits, benefitsIntent, foundWords, isPastedBlock, looksLikeBenefits, namedClient } from "./benefitsIntent";

const BENEFITS = "Annual leave: 18 days\nMedical: RM 2,000 a year\nDental and optical covered\nCompany laptop";

describe("a client's benefits pasted into Bola", () => {
  it("holds a long paste beside the box, and types a few words in as usual", () => {
    expect(isPastedBlock(BENEFITS)).toBe(true);
    expect(isPastedBlock("x".repeat(300))).toBe(true);
    expect(isPastedBlock("Dana Lim")).toBe(false);
    expect(isPastedBlock("is she a fit for the finance job?")).toBe(false);
  });

  it("tells benefits from other text", () => {
    expect(looksLikeBenefits(BENEFITS)).toBe(true);
    expect(looksLikeBenefits("Senior accountant, 5 years in audit, ACCA, Excel and SAP.\nBased in KL.\nNotice: 1 month.")).toBe(false);
  });

  it("reads when asked, asks once when unclear, and leaves ordinary questions alone", () => {
    expect(asksForBenefits("fill these benefits")).toBe(true);
    expect(benefitsIntent("fill these benefits", "anything")).toBe("read");
    expect(benefitsIntent("", BENEFITS)).toBe("ask");
    expect(benefitsIntent("summarise this", "Ahmad, accountant, 5 years in audit, ACCA.\nKL.\nOne month notice.")).toBe("none");
    expect(benefitsIntent("find candidates for this job", `Data analyst\n${BENEFITS}`), "a question with a job's benefits in it").toBe("none");
  });

  it("finds the client named in the words", () => {
    expect(namedClient("fill Northwind's benefits with this")).toBe("Northwind");
    expect(namedClient("put these into Northwind Trading benefits please")).toBe("Northwind Trading");
    expect(namedClient("fill these benefits")).toBe("");
    expect(namedClient("Can you fill in the benefits for this client?")).toBe("");
  });

  it("says how much it found", () => {
    expect(foundWords({ found: 9, items: 18 }, "Northwind Trading Sdn Bhd")).toBe("Found 9 of 18 items for Northwind Trading Sdn Bhd");
    expect(foundWords({ found: 0, items: 18 }, "Northwind")).toBe("Found nothing to fill for Northwind");
  });
});
