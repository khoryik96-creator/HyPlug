import { describe, expect, it } from "vitest";

import { wordsToMark } from "./wordsToMark";

describe("the words marked in a CV", () => {
  it("are any of those typed, several words kept together, beside a boolean search's", () => {
    expect(wordsToMark("", ["sap", "node js", "c++"])).toBe('sap OR "node js" OR "c++"');
    expect(wordsToMark("ifrs AND NOT audit", ["sap"])).toBe("(ifrs AND NOT audit) OR sap");
    expect(wordsToMark("ifrs", []), "nothing to add: as it is").toBe("ifrs");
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
    expect(marked.split(" OR "), "50 words at most").toHaveLength(50);
    const long = Array.from({ length: 48 }, (_, i) => `term${String(i)}`).join(" OR ");
    expect(wordsToMark(long, ["sap", "ifrs", "audit"]), "with those of the boolean search").toBe(`(${long}) OR sap OR ifrs`);
    const full = `"${"a".repeat(990)}" OR sap`;
    expect(wordsToMark(full, ["ifrs"]), "no room for another word: the search alone").toBe(full);
  });

  it("are not said again when the boolean search looks for them already", () => {
    const thirty = Array.from({ length: 30 }, (_, i) => `term${String(i)}`);
    expect(wordsToMark(thirty.join(" OR "), thirty)).toBe(thirty.join(" OR "));
    expect(wordsToMark('Node.js AND "Month End" NEAR/3 close NOT audit', ["node js", "month end", "CLOSE", "sap"])).toBe('(Node.js AND "Month End" NEAR/3 close NOT audit) OR sap');
  });
});
