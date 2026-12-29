import { describe, expect, it } from "vitest";

import { AI_WAIT_MS } from "../aiEmail/AiEmailHelp";
import { maskNumbers, maskText, unmask } from "../aiEmail/mask";
import { spacedAt } from "../clientEmail/richText";
import { hasSignature, markSpoken, nothingWritten, putTidied, sentences, unmarkSpoken } from "./spokenEmail";
import { TIDY_WAIT_MS } from "./useSpokenEmail";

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

  it("keeps amounts said in words from the AI, in English, Malay and Chinese, small counts kept to read", () => {
    const held = new Map<string, string>();
    expect(maskNumbers("allowance six hundred, basic lapan ribu, bonus 八千五, two months notice", held))
      .toBe("allowance ⟦1⟧, basic ⟦2⟧, bonus ⟦3⟧, two months notice");
    expect(Object.fromEntries(held)).toEqual({ "⟦1⟧": "six hundred", "⟦2⟧": "lapan ribu", "⟦3⟧": "八千五" });
    // Said in between in English, and written as said (1.261.0).
    expect(maskNumbers("三点五k or 八 thousand, 兩千五 before, delapan ribu max; 三个月, 一点, 我们一起去, 万一", new Map()))
      .toBe("⟦1⟧ or ⟦2⟧, ⟦3⟧ before, ⟦4⟧ max; 三个月, 一点, 我们一起去, 万一");
  });

  it.each([
    // The server's rule and its own sentences (backend dictations/sort_domain_test.go).
    ["asking twenty six, now eight five", "asking ⟦1⟧, now ⟦2⟧"],
    ["basic eight point five, max Fifteen", "basic ⟦1⟧, max ⟦2⟧"],
    ["between eighteen and twenty", "between ⟦1⟧"],
    ["gaji dua puluh lima, dulu lapan belas", "gaji ⟦1⟧, dulu ⟦2⟧"],
    ["lapan perpuluhan lima sebulan", "⟦1⟧ sebulan"],
    ["call me at zero one two three four five six seven eight", "call me at ⟦1⟧"],
    ["The basic is eight five and the budget is twelve five", "The basic is ⟦1⟧ and the budget is ⟦2⟧"],
    ["Gaji lapan lima", "Gaji ⟦1⟧"],
    // A rough amount in Chinese (platform/redact/salary_test.go).
    ["我现在十几万, 要二十多万, last time 几千块", "我现在⟦1⟧, 要⟦2⟧, last time ⟦3⟧块"],
    ["现在拿千多块, 十几k, 几个月 notice, 几点 call you", "现在拿⟦1⟧块, ⟦2⟧, 几个月 notice, 几点 call you"],
    ["我现在年薪百万, 想要百来万, 三百来万, 年薪百萬", "我现在年薪⟦1⟧, 想要⟦2⟧, ⟦3⟧, 年薪⟦4⟧"],
    ["一天百把块, 千来块, 万把块钱, 百来k, 廿几万", "一天⟦1⟧, ⟦2⟧, ⟦3⟧钱, ⟦4⟧, ⟦5⟧"],
    ["千万不要, 万一, 百来个人, 百分百, 千把次", "千万不要, 万一, 百来个人, 百分百, 千把次"],
  ])("keeps an amount without a thousand in its words from the AI too: %s", (said, sent) => {
    const held = new Map<string, string>();
    expect(maskNumbers(said, held)).toBe(sent);
    expect(sent.replace(/⟦\d⟧/g, (key) => held.get(key) ?? key)).toBe(said); // and put back as said
  });

  it.each(["two months", "two to three years", "one point of contact", "one and a half days", "nine to five", "tiga atau empat bulan", "someone will attend"])(
    "leaves a small number said in words to read: %s",
    (said) => { expect(maskNumbers(said, new Map())).toBe(said); },
  );

  it("keeps a number right after a comma or full stop from the AI", () => {
    const held = new Map<string, string>();
    expect(maskNumbers("the allowance is,600 and .5", held)).toBe("the allowance is,⟦1⟧ and .⟦2⟧");
  });

  it("holds a name said aloud in any case: the speech reader writes it as it likes", () => {
    const names = { them: "Nurul Huda", others: ["Siti Aisyah"] };
    expect(maskText("uh hi nurul, siti is great", new Map(), names, { spoken: true })).toBe("uh hi ⟦NAME⟧, ⟦1⟧ is great");
    expect(maskText("we will meet", new Map(), { them: "Will Tan" })).toBe("we will meet"); // typed: "will" is a word
  });

  it("puts a whole email below a banner it was said after, the banner kept", () => {
    const html = `<p><img data-banner-id="ebn_1"><br>${markSpoken("hi", "s7")}</p>`;
    expect(putTidied(html, "s7", "<p>Hi Nurul,</p>", true)).toBe('<p><img data-banner-id="ebn_1"><br></p><p>Hi Nurul,</p>');
  });

  it("puts a whole email above the quoted email when it was said below it", () => {
    const html = `<p>hello</p><hr><blockquote>Their email</blockquote><p>${markSpoken("hi", "s8")}</p>`;
    expect(nothingWritten("<p></p><hr><blockquote>Their email</blockquote>")).toBe(true);
    expect(putTidied(html, "s8", "<p>Hi Nurul,</p>", true)).toBe("<p>hello</p><p>Hi Nurul,</p><hr><blockquote>Their email</blockquote>");
  });

  it("is put in a space apart from the words at the cursor, none at a paragraph's start", () => {
    const editor = document.createElement("div");
    editor.innerHTML = "<p>Thanks for the call.</p><p></p>";
    document.body.append(editor);
    const at = (node: Node, offset: number) => {
      const r = document.createRange();
      r.setStart(node, offset);
      r.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(r);
    };
    const text = editor.firstChild?.firstChild as Text;
    at(text, text.length);
    expect(spacedAt(editor, "also")).toBe(" also");
    at(text, 6); // "Thanks| for"
    expect(spacedAt(editor, "so much")).toBe(" so much");
    at(text, 0);
    expect(spacedAt(editor, "Hi")).toBe("Hi ");
    at(editor.lastChild as Node, 0);
    expect(spacedAt(editor, "Hi")).toBe("Hi");
    editor.remove();
  });

  it("waits as long for the AI as the AI email help does", () => {
    expect(TIDY_WAIT_MS).toBe(AI_WAIT_MS);
  });
});
