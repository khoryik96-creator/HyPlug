import { describe, expect, it } from "vitest";

import { BENEFITS, type Message, MORE_BENEFITS, MORE_NOT, N, NOT_BENEFITS } from "./benefitsMessagesFixtures";
import { kindSaid, replyToAsk } from "./benefitsReply";
import { spotFile, spotPaste, spotTyped } from "./benefitsSpot";
import { LISTS, NOT_ONE, SAID, TYPED } from "./benefitsWaysFixtures";
import { fileNames, typedNames } from "./findBenefitsCompany";
import { asBenefits, clientsNamed, termsIn } from "./termsKinds";
import { pasteHint, spotTerms, spotTermsTyped } from "./termsSpot";
import { CV_MEDICAL } from "./benefitsTextsFixtures";
import { AGREEMENT, EMAIL_TERMS, SHORT_TERMS, TABLE_TERMS } from "./termsFixtures";

const pasted = (words: string, text: string) => spotTerms(words, text, spotPaste(words, text).benefits);
/** Whether the chat takes a message as terms, as BolaBenefits.tsx decides it. */
const asks = (m: Pick<Message, "kind" | "words" | "text" | "file">): boolean =>
  (m.kind === "drop" ? spotFile(m.file ?? "") === "terms" || (!!m.text && pasted("", m.text).terms)
    : m.kind === "typed" ? spotTermsTyped(m.words ?? "").terms && !spotTyped(m.words ?? "").benefits : pasted(m.words ?? "", m.text ?? "").terms);

describe("a client's terms of business, spotted however they come", () => {
  it.each(Object.entries({ AGREEMENT, EMAIL_TERMS, SHORT_TERMS, TABLE_TERMS }))("pasted: %s, with any words that put it in", (_, text) => {
    for (const words of ["", "for Northwind", "Northwind", "parse this into ATS", "these are Northwind's terms"]) expect(pasted(words, text).terms, words).toBe(true);
    for (const words of ["can you summarise this?", "is this fee ok?", "draft a reply", "translate to Malay"]) expect(pasted(words, text).terms, words).toBe(false);
  });

  it.each([
    "Northwind terms: 18%, 3 months guarantee, 30 days",
    "Northwind TOB 20% fee, 90 days replacement, net 30",
    "Bluewater agreed 18% of annual salary, guarantee 3 months, payment within 30 days",
    "update Northwind fee to 20%",
    "put 20% fee and 3 months guarantee for Northwind",
    "for Bluewater: 20% below RM60k, 22% above, 60 days guarantee, payment 14 days",
    "Contoh Logistik fee 18%, guarantee 60 days",
  ])("typed: %s", (words) => { expect(asks({ kind: "typed", words })).toBe(true); });

  it("believes words that ask to fill terms in, whatever is pasted, and says so to a role that may not", () => {
    expect(pasted("fill in these terms of business", "anything")).toEqual({ terms: true, told: true });
    expect(pasted("", SHORT_TERMS)).toEqual({ terms: true, told: false });
    expect(pasted("put into HyPlug", SHORT_TERMS)).toEqual({ terms: true, told: true });
  });

  it("is said beside the box while the paste waits", () => {
    expect(pasteHint(SHORT_TERMS, true)).toBe("looks like terms of business: type the company, or just press Send");
    expect(pasteHint(SHORT_TERMS, false)).toBe("type your question about it, or just press Send");
  });
});

describe("what only looks like terms", () => {
  it.each([
    "what is Northwind's fee?", "how do I set a 20% fee with 3 months guarantee", "is 18% with 3 months guarantee ok?", "draft an email offering 18% fee, 3 months guarantee and 30 days payment",
    "she wants a 20% increase and has 3 months notice", "remind me to chase Northwind's payment in 30 days", "candidate expects 15% more, notice 2 months", "find candidates with 3 years experience",
    "bonus 10% of annual salary", "the guarantee period is 3 months", "in terms of salary he wants 20% more",
  ])("typed: %s", (words) => { expect(asks({ kind: "typed", words })).toBe(false); });

  it("an invoice, a CV and a job ad", () => {
    expect(pasted("", "INVOICE\nInvoice No: 1042\nPlacement fee 20% of annual salary RM 14,400\nPayment terms: 30 days\nReplacement guarantee: 3 months").terms).toBe(false);
    expect(pasted("", CV_MEDICAL).terms).toBe(false);
    expect(pasted("", "Recruitment Consultant\nResponsibilities:\n- Win new clients at a 20% fee\n- Chase payment within 30 days\nRequirements:\n- 2 years of experience").terms).toBe(false);
  });

  it("none of what recruiters give as benefits, nor of what is neither", () => {
    const messages = [...BENEFITS, ...NOT_BENEFITS].filter((m) => asks(m)).map((m) => m.id);
    // (One of what is not benefits is a client's terms, given there as such.)
    const more = [...MORE_BENEFITS, ...MORE_NOT.filter(([, text]) => !text.startsWith("Terms of business"))].filter(([words, text]) => asks({ kind: text ? "paste" : "typed", words, text }));
    const ways = [SAID, TYPED, NOT_ONE].flatMap((all) => Object.values(all).flat()).filter(({ words, text }) => asks({ kind: text ? "paste" : "typed", words, text }));
    expect([messages, more, ways, Object.values(LISTS).filter((text) => pasted("", text).terms)]).toEqual([[], [], [], []]);
  });
});

describe("whose terms they are", () => {
  it("is found as a client's benefits' company is: in a file's name", () => {
    const hint = (f: string) => { const n = fileNames(asBenefits(f)); return [...n.hints, ...(n.passing ?? []).map((p) => p.name)]; };
    expect(hint("Northwind TOB signed.pdf")).toEqual(["Northwind"]);
    expect(hint("Terms of Business - Northwind Trading.pdf")).toEqual(["Northwind Trading"]);
    expect(hint("Northwind Recruitment Agreement 2026 (signed).pdf")).toEqual(["Northwind"]);
    expect(hint("TOB_Fabrikam_Sdn_Bhd.docx")).toEqual(["Fabrikam Sdn Bhd"]);
    expect(hint("Recruitment Services Agreement.pdf"), "no company").toEqual([]);
  });
  it.each([
    "Northwind terms: 18% fee, 3 months guarantee, 30 days payment", "update Northwind fee to 20%, guarantee 3 months",
    "Northwind TOB 18%, 90 days replacement, net 30", "put 20% fee and 3 months guarantee for Northwind",
  ])("in a typed message, only the client's: %s", (words) => { expect(typedNames(asBenefits(words)).said.map((n) => n.name)).toEqual(["Northwind"]); });
  it("as the document names its client", () => {
    expect(clientsNamed(AGREEMENT)).toEqual([N]);
    expect(clientsNamed("Client: Northwind Trading Sdn Bhd\nFee: 18%")).toEqual([N]);
    for (const said of [
      `Terms of Business\nBetween the agency and ${N} ("the Client")\nFee: 18%`,
      `This Agreement is made on 1 May 2026 between Hunter Search Sdn Bhd and ${N} ("the Client").`,
      `This Agreement is made between Hunter Search Sdn Bhd (Company No. 1234567-X) ("the Agency") and ${N} (Company No. 201901000123) (hereinafter referred to as "the Client").`,
      `BETWEEN\nHunter Search Sdn Bhd (the "Agency")\nAND\n${N} (the "Client")`,
      `made between Hunter Search ("the Agency")\nand ${N} ("the Client")`,
      `This agreement is between ${N} ("the Client") and Hunter Search ("the Agency").`,
      `Our terms with ${N} ("the Client") are below.`,
    ]) expect(clientsNamed(said), said).toEqual([N]);
    expect(clientsNamed('between Hunter Search and Johnson and Partners Sdn Bhd ("the Client")')).toEqual(["Johnson and Partners Sdn Bhd"]);
    expect(clientsNamed(SHORT_TERMS)).toEqual([]);
  });
});

describe("a client's benefits with a word or two of terms in them", () => {
  it.each([
    "Benefits\nProfessional fees reimbursed 100%. Paid annual leave 14 days. Course fee refund within 12 months. Medical RM 2,000 a year. Dental RM 500 a year.",
    "Employee benefits\n- Annual leave: 16 days\n- Medical card, hospital 80%\n- Gym fee 50% refund within 1 month\n- Overtime payment within 30 days\n- Bonus: 10% of annual salary",
  ])("stay benefits: %s", (text) => { expect(pasted("", text).terms).toBe(false); expect(spotPaste("", text).benefits).toBe(true); });
  it("a fee of 100% is no agency's, and paid leave no payment", () => {
    expect(termsIn("Tuition fee 100%, paid annual leave 14 days")).toMatchObject({ fee: false, payment: false, agency: false });
    expect(termsIn("Placement fee 18%, invoice paid in 14 days")).toMatchObject({ fee: true, payment: true, agency: true });
  });
});

describe("what is said while the card waits", () => {
  it.each([["terms", "terms"], ["terms of business", "terms"], ["no, they are its terms of business", "terms"], ["it's their TOB", "terms"], ["benefits", "benefits"], ["No, benefits.", "benefits"]])(
    "%s", (words, kind) => { expect(kindSaid(words)).toBe(kind); });
  it.each(["yes", "Northwind", "what are the terms?", "terms for Northwind", "no"])("not which they are: %s", (words) => { expect(kindSaid(words)).toBeNull(); });
  it("yes, with the terms and the company named", () => {
    expect(replyToAsk(asBenefits("read the terms into Northwind"))).toEqual({ yes: true, name: "Northwind" });
    expect(replyToAsk(asBenefits("yes, terms of business for Northwind"))).toEqual({ yes: true, name: "Northwind" });
  });
});

describe("a file by its name", () => {
  it.each([["Northwind TOB signed.pdf", "terms"], ["Northwind_Terms_of_Business.docx", "terms"], ["Recruitment agreement.pdf", "terms"], ["Signed contract Northwind.pdf", "terms"], ["Agency fees 2027.pdf", "terms"],
    ["Northwind T&C.pdf", "terms"], ["Northwind benefits and TOB.pdf", "unsaid"], ["Employment contract Dana.pdf", "unsaid"], ["Offer letter agreement.pdf", "other"], ["Dana CV.pdf", "other"], ["scan0001.pdf", "unsaid"],
    ["Contoh benefits agreement.pdf", "benefits"], ["Terms of Business.xlsx", "unreadable"]])("%s: %s", (name, is) => { expect(spotFile(name)).toBe(is); });
});
