import { afterEach, describe, expect, it, vi } from "vitest";

import { clearToken, setToken } from "../auth";
import { callPartsOf, clearCallDraft, clearCallDrafts, noCallParts, readCallDraft, setDraftsOwner, shownAnswers, writeCallDraft } from "./callDraft";
import { localDay } from "./noteDates";

const ALL = { keep: true, dictate: true, sensitive: true };

const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const KEY = "hiringplug.callDraft:tnt_1:usr_aina:candidate.reference:cand_1";

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("a call page's draft", () => {
  it("is kept in this tab under the person signed in, the page and the record", () => {
    setToken(tokenOf("usr_aina"));
    writeCallDraft("candidate.reference", "cand_1", { other: "Would rehire" });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? "")).toEqual({ other: "Would rehire", v: 1 });
    expect(readCallDraft("candidate.reference", "cand_1")).toEqual({ other: "Would rehire", v: 1 });
    expect(readCallDraft("candidate.update_call", "cand_1"), "another page").toBeNull();
    expect(readCallDraft("candidate.reference", "cand_2"), "another record").toBeNull();
  });

  it("is not kept, nor read, with nobody signed in", () => {
    clearToken();
    writeCallDraft("candidate.reference", "cand_1", { other: "x" });
    expect(sessionStorage.length).toBe(0);
    sessionStorage.setItem(KEY, JSON.stringify({ v: 1, other: "x" }));
    expect(readCallDraft("candidate.reference", "cand_1")).toBeNull();
  });

  it("is not another person's: theirs is not read, and goes once someone else types on a call page", () => {
    setToken(tokenOf("usr_aina"));
    writeCallDraft("candidate.reference", "cand_1", { other: "Aina's" });
    setToken(tokenOf("usr_lim"));
    expect(readCallDraft("candidate.reference", "cand_1")).toBeNull();
    writeCallDraft("contact.bd_call", "cont_1", { other: "Lim's" });
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("hiringplug.callDraft:"))).toEqual(["hiringplug.callDraft:tnt_1:usr_lim:contact.bd_call:cont_1"]);
  });

  it("ignores and removes one that cannot be read, or written by another shape of the form", () => {
    setToken(tokenOf("usr_aina"));
    sessionStorage.setItem(KEY, "{not json");
    expect(readCallDraft("candidate.reference", "cand_1")).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    for (const old of [JSON.stringify({ v: 99, other: "x" }), "[1]", "null"]) {
      sessionStorage.setItem(KEY, old);
      expect(readCallDraft("candidate.reference", "cand_1")).toBeNull();
      expect(sessionStorage.getItem(KEY)).toBeNull();
    }
  });

  it("is removed when empty, when saved, and all of them on signing out (nothing else in the tab)", () => {
    setToken(tokenOf("usr_aina"));
    writeCallDraft("candidate.reference", "cand_1", { other: "x" });
    writeCallDraft("candidate.reference", "cand_1", null);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    writeCallDraft("candidate.reference", "cand_1", { other: "x" });
    clearCallDraft("candidate.reference", "cand_1");
    expect(sessionStorage.getItem(KEY)).toBeNull();
    writeCallDraft("candidate.reference", "cand_1", { other: "x" });
    writeCallDraft("contact.client_meeting", "cont_1", { other: "y" });
    sessionStorage.setItem("hiringplug.other", "kept");
    clearCallDrafts();
    expect(Object.keys(sessionStorage).sort()).toEqual(["hiringplug.other", "hiringplug.token"]);
  });

  it("is not written again while signing out goes on (a call still recording), until someone signs in afresh", () => {
    setToken(tokenOf("usr_wong"));
    writeCallDraft("candidate.update_call", "cand_1", { other: "x" });
    clearCallDrafts();
    writeCallDraft("candidate.update_call", "cand_1", { other: "x", spoken: "expects RM9,000" });
    expect(Object.keys(sessionStorage)).toEqual(["hiringplug.token"]);
    setToken(tokenOf("usr_tan"));
    writeCallDraft("candidate.update_call", "cand_1", { other: "y" });
    expect(readCallDraft("candidate.update_call", "cand_1")).toEqual({ other: "y", v: 1 });
  });

  it("of another person goes as soon as someone else signs in in this tab", () => {
    setToken(tokenOf("usr_aina"));
    writeCallDraft("candidate.screening_call", "cand_1", { other: "Aina's" });
    setDraftsOwner("tnt_1:usr_aina");
    expect(readCallDraft("candidate.screening_call", "cand_1"), "the same person: kept").not.toBeNull();
    setToken(tokenOf("usr_lim"));
    setDraftsOwner("tnt_1:usr_lim");
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("hiringplug.callDraft:"))).toEqual([]);
  });

  it("leaves the page working when the tab's storage is refused (a private window, full)", () => {
    setToken(tokenOf("usr_aina"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceededError"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    expect(() => { writeCallDraft("candidate.reference", "cand_1", { other: "x" }); }).not.toThrow();
    expect(readCallDraft("candidate.reference", "cand_1")).toBeNull();
    expect(() => { clearCallDrafts(); }).not.toThrow();
  });
});

describe("the parts of a call kept", () => {
  it("takes only what it can use", () => {
    expect(callPartsOf({ answers: { a: "yes", b: 3 }, other: 5, spoken: "said", sensitive: "yes", call: { text: 1 } }, ALL))
      .toEqual({ answers: { a: "yes" }, other: "", spoken: "said", sensitive: false, call: null, waits: null, outcome: null, remindOn: null });
    expect(callPartsOf({ call: { text: "the call", seconds: 60, keep: false, unsorted: "the call" } }, ALL).call, "its words still to sort, not lost unsaid").toEqual({ text: "the call", seconds: 60, keep: false, unsorted: "the call" });
    expect(callPartsOf({ call: { text: "the call", seconds: 60, keep: true, lost: 2 } }, ALL).call, "its parts that could not be written, still told").toEqual({ text: "the call", seconds: 60, keep: true, lost: 2 });
    expect(callPartsOf({ call: { text: "the call", seconds: 60, keep: true } }, { ...ALL, keep: false }).call, "kept only by a role that may").toEqual({ text: "the call", seconds: 60, keep: false });
  });

  it("does not bring back how the call ended from a draft written before 1.200.2: the forms can no longer show or take it off", () => {
    const day = localDay(1);
    expect(callPartsOf({ outcome: "call_back", remindOn: day }, ALL)).toMatchObject({ outcome: null, remindOn: null });
    expect(callPartsOf({ outcome: "interested", other: "Keen on Penang" }, ALL)).toMatchObject({ other: "Keen on Penang", outcome: null });
    expect(noCallParts(callPartsOf({ outcome: "voicemail" }, ALL)), "only how it ended: nothing to bring back").toBe(true);
  });

  it("brings back a call being recorded as its words so far, to sort before saving: the rest of the call can still be recorded", () => {
    const p = callPartsOf({ spoken: "Hello, RM9,000", waits: { seconds: 75, words: "Hello, RM9,000" } }, ALL);
    expect(p.call, "no ended call, which would stop Record call").toBeNull();
    expect(p.waits).toEqual({ seconds: 75, words: "Hello, RM9,000" });
  });

  it("brings back only what the role may still see and change", () => {
    const d = { spoken: "expects RM9,000", waits: { seconds: 75, words: "expects RM9,000" }, sensitive: true, other: "x" };
    const p = callPartsOf(d, { keep: false, dictate: false, sensitive: false });
    expect(p.spoken, "no call notes box: never saved unseen").toBe("");
    expect(p.waits).toBeNull();
    expect(p.sensitive, "a tick that cannot be seen or unticked").toBe(false);
    expect(p.other).toBe("x");
  });

  it("is nothing when nothing was typed, spoken or recorded, in the sections shown", () => {
    expect(noCallParts(callPartsOf({ answers: { a: "  " }, other: " ", sensitive: true }, ALL))).toBe(true);
    expect(noCallParts(callPartsOf({ answers: { a: "yes" } }, ALL))).toBe(false);
    expect(shownAnswers({ a: "yes", hidden: "no" }, ["a"])).toEqual({ a: "yes" });
    expect(shownAnswers({ hidden: "no" }, null), "the sections still loading: all kept").toEqual({ hidden: "no" });
  });
});
