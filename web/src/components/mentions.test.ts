import { describe, expect, it } from "vitest";

import { matching, mentionAt, putMention, sameTags, taggedIn, tagsAfterEdit, tagsIn, withTags, type Teammate } from "./mentions";

const team: Teammate[] = [
  { id: "usr_a", name: "Aida Rahman", seesSensitive: true },
  { id: "usr_b", name: "Ben Tan", seesSensitive: false },
  { id: "usr_c", name: "Ann", seesSensitive: false },
  { id: "usr_d", name: "Ann Lee", seesSensitive: false },
];

describe("mentionAt", () => {
  it("finds an @ being typed at the start or after a space", () => {
    expect(mentionAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionAt("Hi @Ai", 6)).toEqual({ start: 3, query: "Ai" });
    expect(mentionAt("Hi @Aida Ra", 11)).toEqual({ start: 3, query: "Aida Ra" });
    expect(mentionAt("(@Be", 4)).toEqual({ start: 1, query: "Be" });
  });
  it("is not an email address, nor past the end of a line or a long sentence", () => {
    expect(mentionAt("ben@maju.com", 12)).toBeNull();
    expect(mentionAt("@Aida\nnext", 10)).toBeNull();
    expect(mentionAt("@ Aida", 6)).toBeNull();
    expect(mentionAt("@Aida please call her back today", 32)).toBeNull();
    expect(mentionAt("no tag here", 5)).toBeNull();
  });
});

describe("matching", () => {
  it("puts names that start with it first, then a word in them", () => {
    expect(matching(team, "a").map((t) => t.name)).toEqual(["Aida Rahman", "Ann", "Ann Lee", "Ben Tan"]);
    expect(matching(team, "ta").map((t) => t.name)).toEqual(["Ben Tan"]);
    expect(matching(team, "").length).toBe(4);
    expect(matching(team, "zz")).toEqual([]);
  });
});

describe("putMention", () => {
  it("puts the name in place of what was typed, with a space after", () => {
    expect(putMention("Hi @Ai", 3, 6, "Aida Rahman")).toEqual({ value: "Hi @Aida Rahman ", caret: 16 });
    expect(putMention("Hi @Ai please", 3, 6, "Aida Rahman")).toEqual({ value: "Hi @Aida Rahman please", caret: 15 });
    expect(putMention("@Aixx call", 0, 3, "Aida Rahman")).toEqual({ value: "@Aida Rahman call", caret: 12 });
  });
});

describe("tags", () => {
  it("finds whole names, the longest first", () => {
    expect(tagsIn("@Ann Lee and @Ann, not ann@x.com or @Annabel", ["Ann", "Ann Lee"])).toEqual([
      { from: 0, to: 8, name: "Ann Lee" }, { from: 13, to: 17, name: "Ann" },
    ]);
  });
  it("says who is still tagged when the note is saved", () => {
    expect(taggedIn("@aida rahman please, and @Ben Tan", team).map((t) => t.id)).toEqual(["usr_a", "usr_b"]);
    expect(taggedIn("Aida Rahman without the @", team)).toEqual([]);
  });
  it("splits a note into its words and its tags", () => {
    expect(withTags("Call her, @Ben Tan.", ["Ben Tan"])).toEqual([
      { text: "Call her, ", tag: false }, { text: "@Ben Tan", tag: true }, { text: ".", tag: false },
    ]);
    expect(withTags("No tags", [])).toEqual([{ text: "No tags", tag: false }]);
  });
});

describe("who a text tags once it is edited", () => {
  const ben = { id: "usr_ben", name: "Ben Tan" }, aida = { id: "usr_aida", name: "Aida" }, team = [{ ...ben, seesSensitive: true }];
  it("adds who is named now, and takes out only whose name was there and is gone", () => {
    expect(tagsAfterEdit([aida], "@Aida call", "@Aida @Ben Tan call", team)).toEqual(["usr_aida", "usr_ben"]);
    expect(tagsAfterEdit([aida], "@Aida call", "call", []), "taken out").toEqual([]);
    expect(tagsAfterEdit([aida], "@Aida call", "@Aida call at 3", []), "one who left stays tagged").toEqual(["usr_aida"]);
    expect(tagsAfterEdit([aida], "call", "call at 3", []), "renamed since: the words never named them").toEqual(["usr_aida"]);
    expect(tagsAfterEdit([ben], "@Ben Tan call", "@Ben Tan call at 3", team), "once").toEqual(["usr_ben"]);
  });

  it("knows the same people in another order", () => {
    expect(sameTags(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameTags(["a"], ["a", "b"])).toBe(false);
    expect(sameTags(["a", "c"], ["a", "b"])).toBe(false);
    expect(sameTags([], [])).toBe(true);
  });
});
