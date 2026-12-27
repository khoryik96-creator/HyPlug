import { describe, expect, it } from "vitest";

import { wordsToMark } from "./wordsToMark";

describe("the words marked in a CV", () => {
  it("are any of those typed, several words kept together, beside a boolean search's", () => {
    expect(wordsToMark("", ["sap", "node js", "c++"])).toBe('sap OR "node js" OR "c++"');
    expect(wordsToMark("ifrs AND NOT audit", ["sap"])).toBe("(ifrs AND NOT audit) OR sap");
    expect(wordsToMark("ifrs", [])).toBe("(ifrs)");
    expect(wordsToMark("", [])).toBe("");
  });

  it("never read as rules, nor break the search", () => {
    expect(wordsToMark("", ["and", "Near", 'the "best"', '"'])).toBe('"and" OR "Near" OR "the  best"');
  });

  it("stay within what the server takes", () => {
    const words = Array.from({ length: 300 }, (_, i) => `word${String(i)}`);
    const marked = wordsToMark("", words);
    expect(marked.length).toBeLessThanOrEqual(1000);
    expect(marked.startsWith("word0 OR word1 OR ")).toBe(true);
    expect(marked.endsWith(" OR")).toBe(false);
  });
});
