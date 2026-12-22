import { describe, expect, it } from "vitest";

import { nameInWords } from "./benefitsCompany";
import { BENEFITS, type Message, MORE_BENEFITS, MORE_NOT, NOT_BENEFITS } from "./benefitsMessagesFixtures";
import { pasteHint, spotFile, spotPaste, spotTyped } from "./benefitsSpot";
import { B_EN, B_MALAY, CV_MEDICAL, JD_SHORT_BENEFITS } from "./benefitsTextsFixtures";

/** Whether Bola asks about a message, as its chat decides it. */
function asks(m: Pick<Message, "kind" | "words" | "text" | "file">): boolean {
  if (m.kind === "drop") return ["benefits", "unsaid"].includes(spotFile(m.file ?? "")) && (!m.text || spotPaste("", m.text).benefits);
  if (m.kind === "typed") return spotTyped(m.words ?? "").benefits;
  return spotPaste(m.words ?? "", m.text ?? "", nameInWords(m.words ?? "").firm).benefits;
}
const line = ([words, text]: [string, string]) => ({ kind: text ? "paste" as const : "typed" as const, words, text });

describe("a client's benefits, spotted however they come", () => {
  it.each(BENEFITS)("asks: $id", (m) => { expect(asks(m)).toBe(true); });
  it.each(MORE_BENEFITS)("asks: %j %j", (words, text) => { expect(asks(line([words, text]))).toBe(true); });

  it("believes words that ask to fill benefits, whatever is pasted, and knows a request from a question", () => {
    const chinese = "员工福利\n年假 14 天\n病假 14 天\n医疗保险\n牙科 RM300\n年终奖金"; // not told by itself: a list with no English or Malay word
    expect(spotPaste("", chinese).benefits).toBe(false);
    expect(spotPaste("fill these benefits", chinese)).toEqual({ benefits: true, told: true });
    expect(spotPaste("Northwind perks 2027", "anything")).toEqual({ benefits: true, told: true });
    expect(spotPaste("what benefits does this mention?", "anything").benefits).toBe(false);
  });

  it("says whether the words ask to put them in (a role that may not is told so)", () => {
    const list = "AL 14\nMC 14\nGHS\nDental RM300";
    expect(spotPaste("", list)).toEqual({ benefits: true, told: false });
    expect(spotPaste("summarise this", list).told).toBe(false);
    expect(spotPaste("masukkan ni", list).told).toBe(true);
    expect(spotPaste("to ATS pls", list).told).toBe(true);
    expect(spotTyped("Bluewater: AL 14, MC 14, GHS, dental RM300").told).toBe(false);
    expect(spotTyped("add to Bluewater: AL 14, MC 14, GHS, dental RM300").told).toBe(true);
  });
});

describe("what only looks like benefits", () => {
  it.each(NOT_BENEFITS)("does not ask: $id", (m) => { expect(asks(m)).toBe(false); });
  it.each(MORE_NOT)("does not ask: %j %j", (words, text) => { expect(asks(line([words, text]))).toBe(false); });
});

it("asks for the company beside pasted benefits only, and only of one who may change them", () => {
  for (const t of [B_EN, B_MALAY]) expect(pasteHint(t, true)).toBe("looks like benefits: type the company, or just press Send");
  expect(pasteHint(B_EN, false)).not.toMatch(/company/);
  for (const t of [JD_SHORT_BENEFITS, CV_MEDICAL]) expect(pasteHint(t, true)).toBe("type your question about it, or just press Send");
});

describe("a file, by its name", () => {
  it.each([
    ["Northwind Benefits 2027.pdf", "benefits"], ["Offer letter benefits.docx", "benefits"], ["IMG_4471.jpg", "unsaid"], ["Dana Lim.pdf", "unsaid"], ["photo.HEIC", "unsaid"],
    ["Dana_Lim_CV_2026.pdf", "other"], ["Résumé - Dana.docx", "other"], ["payslip nov.pdf", "other"], ["JD Senior Accountant.pdf", "other"],
    ["benefits.xlsx", "unreadable"], ["clip.mp4", "unreadable"], ["benefits", "unreadable"],
  ])("%s: %s", (name, kind) => { expect(spotFile(name)).toBe(kind); });
});

it("never takes long over a paste, even one made of nothing", () => {
  const start = performance.now();
  for (const t of ["a", "a ", "1 ", "AL 14\n", "\n \n", "a | ", "\t", "Ab Cd ", "-\n"]) {
    spotPaste("", t.repeat(20000 / t.length));
    spotTyped(t.repeat(1000 / t.length));
  }
  expect(performance.now() - start).toBeLessThan(5000); // well under a second here; seconds each before blank lines were dropped
});
