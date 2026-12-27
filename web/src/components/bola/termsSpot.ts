// Bola spots a client's terms of business (1.270.0) in what is pasted, typed
// or dropped, as benefitsSpot.ts spots its benefits: by code alone, so
// nothing leaves the browser to find out. Pure: unit tested.
import { ABOUT_ONE, isOther, MAKES_OTHER, PUT_IN, putsIn, QUESTION, spotPaste, TASK } from "./benefitsSpot";
import { TERMS_SAID, termsIn } from "./termsKinds";

/** Terms or not; told: the words ask to put them in. */
export type SpottedTerms = { terms: boolean; told: boolean };
const NOT: SpottedTerms = { terms: false, told: false };
/** An invoice says the fee and when to pay it too. */
const INVOICE = /\binvoice\s*(?:no\b|number\b|#)|^\W*(?:tax\s+)?invoice\W*$|^\W*invoice date\s*:/im;
/** Something else asked of what was given: a question, a draft, a summary. */
const asksElse = (words: string) => MAKES_OTHER.test(words) || ((QUESTION.test(words) || TASK.test(words)) && !PUT_IN.test(words));

/** Whether a pasted text (or a text file) is a client's terms; benefits: it reads as a list of benefits, which few terms do. */
export function spotTerms(words: string, text: string, benefits: boolean): SpottedTerms {
  if (asksElse(words)) return NOT;
  const yes: SpottedTerms = { terms: true, told: putsIn(words) };
  if (PUT_IN.test(words) && TERMS_SAID.test(words) && !TASK.test(words)) return yes; // "fill in these terms" is always believed
  const { fee, rest, guarantee, payment, headed, agency } = termsIn(text);
  if (INVOICE.test(text)) return NOT;
  if (fee && rest >= 2 && (!benefits || agency)) return yes; // a list of benefits says "professional fees 50%", "refund" and "paid" too
  const some = (fee && rest >= 1) || (headed && guarantee && payment); // a set fee, not a share of the salary
  return some && !benefits && !isOther(text) ? yes : NOT;
}

/** Whether a message typed (or said) in one go gives a client's terms: "Northwind terms: 18%, 3 months guarantee, 30 days". */
export function spotTermsTyped(words: string): SpottedTerms {
  if (asksElse(words) || TASK.test(words) || (ABOUT_ONE.test(words) && !TERMS_SAID.test(words))) return NOT;
  const { fee, guarantee, payment } = termsIn(words), asks = PUT_IN.test(words), rate = /\d\s?(?:%|per\s?cent\b)/i.test(words);
  const given = [guarantee, payment].filter(Boolean).length;
  const terms = (fee && (given > 0 || asks)) || (rate && (given === 2 || (TERMS_SAID.test(words) && (given > 0 || asks || /\bterms\b[^:\n]{0,40}:/i.test(words)))));
  return terms ? { terms, told: putsIn(words) } : NOT;
}

let last = { text: "", is: "" };
/** What the box says beside a pasted text that waits for Send: a client's benefits or terms need only their company. Asked at every key typed, so the last text's answer is kept. */
export function pasteHint(text: string, mayChange: boolean): string {
  if (last.text !== text) {
    const { benefits } = spotPaste("", text);
    last = { text, is: spotTerms("", text, benefits).terms ? "terms of business" : benefits ? "benefits" : "" };
  }
  return mayChange && last.is ? `looks like ${last.is}: type the company, or just press Send` : "type your question about it, or just press Send";
}
