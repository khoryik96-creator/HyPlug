import { describe, expect, it } from "vitest";

import type { Note } from "../api/client";
import { callHeld, callLines, callWhenWho } from "./callLines";

describe("a call note's lines", () => {
  it("are each a section's label and its answer, the call's own header left out", () => {
    expect(callLines("Call on 8 Nov 2026 by Aina\n\nRFL: wants regional scope\nNotes in passing")).toEqual([
      { label: "RFL", text: "wants regional scope", gap: true }, { label: null, text: "Notes in passing", gap: false },
    ]);
  });

  it("take a long section's label, as a contact's business development call has", () => {
    expect(callLines("Hiring needs (roles, headcount, seniority): two finance managers")).toEqual([
      { label: "Hiring needs (roles, headcount, seniority)", text: "two finance managers", gap: false },
    ]);
    expect(callLines(`${"x".repeat(61)}: too long to be a label`)[0]?.label, "a sentence with a colon stays a sentence").toBeNull();
  });

  it("leave out only the header the server writes, which the header shows instead (review of 1.136.0)", () => {
    expect(callLines("RFL: wants regional scope\nCall on Monday by Hafiz")).toEqual([
      { label: "RFL", text: "wants regional scope", gap: false }, { label: null, text: "Call on Monday by Hafiz", gap: false }, // their own words
    ]);
  });
});

describe("who made a call and when", () => {
  const note = (body: string): Note => ({
    id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "screening", body, sensitive: false,
    authorId: "usr_aina", authorName: "Aina Rahman", createdAt: "2026-11-09T09:00:00Z", mentions: [], attendees: [], version: 1,
  });

  it("is the header's day and caller when the call was logged later or by someone else (review of 1.136.0)", () => {
    expect(callHeld("Call on 8 Nov 2026 by Hafiz Ismail\n\nRFL: wants regional scope")).toEqual({ on: "2026-11-08", by: "Hafiz Ismail" });
    expect(callHeld("RFL: wants regional scope")).toBeNull();
    expect(callHeld("Call on 8 Foo 2026 by Hafiz"), "not a month").toBeNull();
    const held = callWhenWho(note("Call on 8 Nov 2026 by Hafiz Ismail\n\nRFL: wants regional scope"));
    expect(held.text).toBe("8 Nov 2026 · Hafiz Ismail"); // not the day it was logged, nor who logged it
    expect(held.title).toMatch(/^Call on Sunday 8 November 2026 by Hafiz Ismail; logged by Aina Rahman, Monday 9 November 2026, /);
  });

  it("is when it was written and by whom otherwise", () => {
    const own = callWhenWho(note("RFL: wants regional scope"));
    expect(own.text).toMatch(/ · Aina Rahman$/);
    expect(own.title).toMatch(/^Monday 9 November 2026, /);
  });
});
