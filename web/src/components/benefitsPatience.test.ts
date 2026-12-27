import { describe, expect, it } from "vitest";

import { READING_PATIENCE_MS } from "./useReading";

describe("waiting for a client's benefits or terms to be read", () => {
  it("lasts longer than the parts of a long file take", () => {
    // Up to five parts, one after another, and a thorough AI may take two minutes and more for each.
    expect(READING_PATIENCE_MS).toBeGreaterThan(5 * 2 * 60_000);
  });
});
