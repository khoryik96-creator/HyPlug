import { describe, expect, it } from "vitest";

import { DROP_READING_PATIENCE_MS } from "./BenefitsDropReading";
import { READING_PATIENCE_MS } from "./bola/BolaBenefits";

describe("waiting for a client's benefits to be read", () => {
  it("lasts longer than the parts of a long file take, in the chat and under Documents alike", () => {
    // Up to five parts, one after another, and a thorough AI may take two minutes and more for each.
    expect(READING_PATIENCE_MS).toBeGreaterThan(5 * 2 * 60_000);
    expect(DROP_READING_PATIENCE_MS).toBe(READING_PATIENCE_MS);
  });
});
