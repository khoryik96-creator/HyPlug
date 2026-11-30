import { describe, expect, it } from "vitest";

import { maskNumbers, unmask } from "../aiEmail/mask";
import { hasSignature, markSpoken, nothingWritten, putTidied, sentences, unmarkSpoken } from "./spokenEmail";

describe("an email said aloud", () => {
  it("is sent one sentence a line, so a line taken out keeps the rest", () => {
    expect(sentences("  Hi there.  Thanks for the call!   Tuesday works? ok ")).toBe("Hi there.\nThanks for the call!\nTuesday works?\nok");
  });

  it("is a whole email when nothing else is written yet, a signature or a quoted email aside", () => {
    expect(nothingWritten("")).toBe(true);
    expect(nothingWritten("<p><br></p><div data-signature>Ahmad Ali</div>")).toBe(true);
    expect(nothingWritten("<p></p><hr><p>From: Nurul</p><blockquote>Hello</blockquote>")).toBe(true);
    expect(nothingWritten("<p>Dear Nurul,</p><div data-signature>Ahmad</div>")).toBe(false);
    expect(hasSignature("<div data-signature>Ahmad</div>")).toBe(true);
    expect(hasSignature("<p>Ahmad</p>")).toBe(false);
  });

  it("takes its words' place when tidied: own paragraphs for a whole email, run in for a passage", () => {
    const tidied = "<p>Hi Nurul,</p><p>Thanks.</p>";
    const whole = `<p>${markSpoken("hi nurul thanks", "s1")}</p><div data-signature>Ahmad</div>`;
    expect(putTidied(whole, "s1", tidied, true)).toBe('<p>Hi Nurul,</p><p>Thanks.</p><div data-signature="">Ahmad</div>');
    const part = `<p>Dear Nurul, ${markSpoken("also the cvs <attached>", "s2")}</p>`;
    expect(putTidied(part, "s2", "<p>Also, the CVs are attached.</p><p>More soon.</p>", false))
      .toBe("<p>Dear Nurul, Also, the CVs are attached.<br><br>More soon.</p>");
    expect(unmarkSpoken(part, "s2")).toBe("<p>Dear Nurul, also the cvs &lt;attached&gt;</p>");
    expect(putTidied("<p>gone</p>", "s3", tidied, true)).toBe("<p>gone</p>"); // nothing to replace
  });

  it("keeps the signature when a whole email was said with the cursor in it", () => {
    const inSignature = `<div data-signature="">${markSpoken("hi nurul thanks", "s4")}Ahmad Ali</div>`;
    expect(putTidied(inSignature, "s4", "<p>Hi Nurul,</p><p>Thanks.</p>", true))
      .toBe('<p>Hi Nurul,</p><p>Thanks.</p><div data-signature="">Ahmad Ali</div>');
  });

  it("greets each of many by their own first name, a field filled for each", () => {
    expect(unmask("Hi ⟦NAME⟧,", new Map(), { greet: "[First name]" })).toBe("<p>Hi [First name],</p>");
    expect(unmask("Hi ⟦NAME⟧,", new Map(), { them: "Nurul Huda" })).toBe("<p>Hi Nurul,</p>");
  });

  it("has every number kept from the AI, placeholders left as they are", () => {
    const held = new Map([["⟦1⟧", "x"]]);
    expect(maskNumbers("⟦1⟧ at 3pm, 2 CVs, allowance 600, 1.5 months", held)).toBe("⟦1⟧ at ⟦2⟧pm, ⟦3⟧ CVs, allowance ⟦4⟧, ⟦5⟧ months");
    expect([...held.values()]).toEqual(["x", "3", "2", "600", "1.5"]);
  });
});
