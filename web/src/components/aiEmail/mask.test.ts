import { describe, expect, it } from "vitest";

import { type Held, maskHtml, maskText, unmask, unmaskSubject } from "./mask";

describe("what the AI sees of an email", () => {
  it("holds back pay, contact details, links and fields, and puts them back as they were", () => {
    const held: Held = new Map();
    const html = '<p>Hi Siti,</p><p>The offer is RM 9,500 a month (12,000 with bonus). Call me on +60 12-345 6789 or nurul@hyppies.my.</p>'
      + '<p>Book here: <a href="https://ats.example/book/abc">pick a time</a>. Notice: <span data-field="candidate.noticePeriod">1 month</span>.</p><p>Nurul</p>';
    const text = maskHtml(html, held, { them: "Siti Aisyah", me: "Nurul Huda" });
    for (const leak of ["Siti", "Aisyah", "9,500", "12,000", "345 6789", "nurul@hyppies.my", "ats.example", "1 month", "Nurul"]) {
      expect(text, leak).not.toContain(leak);
    }
    expect(text).toContain("Hi ⟦NAME⟧,");
    expect(text).toContain("\n\n"); // paragraphs kept apart
    expect(text).not.toContain("⟦ME⟧"); // only the first name signs it: it comes back as written

    const written = text.replace("Hi ⟦NAME⟧,", "Dear ⟦NAME⟧,");
    const back = unmask(written, held, { them: "Siti Aisyah", me: "Nurul Huda" });
    expect(back).toContain("<p>Dear Siti,</p>");
    expect(back).toContain("RM 9,500");
    expect(back).toContain("12,000");
    expect(back).toContain("+60 12-345 6789");
    expect(back).toContain('<a href="https://ats.example/book/abc">pick a time</a>');
    expect(back).toContain('<span data-field="candidate.noticePeriod">1 month</span>');
    expect(back).toContain("<p>Nurul</p>");
  });

  it("puts names back exactly as they were written, not just the first name", () => {
    const held: Held = new Map();
    const names = { them: "Siti Aisyah", me: "Demo owner", others: ["Wei Tan"] };
    const text = maskText("Dear Ms Aisyah, as the owner said, Siti Aisyah and Wei Tan fit. Demo owner", held, names);
    for (const leak of ["Aisyah", "Siti", "Wei", "Tan", "Demo"]) expect(text, leak).not.toContain(leak);
    expect(text).toContain("the owner said"); // a word that is also part of a name, not written as the name
    expect(text.endsWith("⟦ME⟧")).toBe(true);
    expect(unmask(text, held, names)).toBe("<p>Dear Ms Aisyah, as the owner said, Siti Aisyah and Wei Tan fit. Demo owner</p>");
  });

  it("leaves ordinary words that are also someone's name", () => {
    const held: Held = new Map();
    const names = { them: "Will Tan" };
    const text = maskText("I will call you. Will, does Thursday suit?", held, names);
    expect(text).toBe("I will call you. ⟦NAME⟧, does Thursday suit?");
    expect(unmask(text, held, names)).toBe("<p>I will call you. Will, does Thursday suit?</p>");
  });

  it("holds back pay in any currency, and leaves a language's version", () => {
    const text = maskText("She earns CHF 950 a day, was on AED 700 and wants €800; knows PHP 8.", new Map());
    for (const leak of ["950", "700", "800"]) expect(text, leak).not.toContain(leak);
    expect(text).toContain("knows PHP 8.");
  });

  it.each([
    "The offer is 900 KWD monthly", "950 CHF a day", "950 francs a day", "850 dirhams", "₺950 a day", "₪950 a day", "₦950", "₽950",
    "Dhs 950", "Rs 950 a day", "NTD 950", "RMB 950", "Rp 15.000.000 a month", "950 New Taiwan dollars", "12 000 zł", "KWD 900", "CHF 9'500",
  ])("holds back pay under 1,000, before its currency or after it: %s", (said) => {
    const held: Held = new Map();
    const text = maskText(`${said}, from 2027.`, held);
    expect(text.replace(/⟦\d+⟧/g, "").replace("2027", "")).not.toMatch(/\d/);
    expect(text).toContain("2027");
    expect(unmaskSubject(text, held)).toBe(`${said}, from 2027.`);
  });

  it("keeps years, and gives the same thing the same placeholder", () => {
    const held: Held = new Map();
    const text = maskText("Since 2019, earning 8k; 8k is what she wants.", held);
    expect(text).toBe("Since 2019, earning ⟦1⟧; ⟦1⟧ is what she wants.");
  });

  it("escapes what the AI wrote, and leaves an unknown placeholder visible", () => {
    const held: Held = new Map();
    expect(unmask("Hi ⟦NAME⟧ <b>bold</b>\n\n⟦7⟧", held, {})).toBe("<p>Hi there &lt;b&gt;bold&lt;/b&gt;</p><p>⟦7⟧</p>");
    held.set("⟦1⟧", "RM 5,000");
    expect(unmaskSubject("Offer: ⟦1⟧ for ⟦NAME⟧", held, { them: "Wei Tan" })).toBe("Offer: RM 5,000 for Wei");
  });
});
