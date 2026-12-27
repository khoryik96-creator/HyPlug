// What is typed or said while Bola's card waits (1.256.0): yes, no, or the
// company. Every word must be a part of such an answer; anything else ("add
// optical RM200", "what is her notice period?") is an ordinary message.
// Pure: unit tested.
import type { Kind } from "./benefitsIntent";
import { namesInWords } from "./benefitsNames";
import { COUNTRY } from "./ordinaryWords";

const NO = new RegExp(String.raw`^(?:(?:no|nope|nah|tak|tidak)(?:[\s,]+(?:thanks|thank you|just chat|leave it))?|cancel|skip|just chat|leave it`
  + String.raw`|(?:(?:no|nope|nah)[\s,]+)?(?:don't|dont|do not|jangan|no need(?: to)?|tak payah|tak nak)(?:\s+(?:parse|read|put|fill|add|save|import|masukkan|isi|simpan|it|them|this|these|in|ni|tu))*)[\s.!]*$`, "i");
const YES = /^(?:yes|yep|yeah|yup|y|ya|ok|okay|sure|go ahead|do it|betul|boleh)(?=$|[\s,.!-])[\s,.!-]*/i;
const WRONG = /^(?:no|nope|nah|tak|tidak|bukan)\b[\s,.!-]*/i;
// Never a yes: a question, with or without its mark ("should i put this in ats"), a client to add or put somewhere, and reading to someone.
const ASKS = /^(?:should(?! be\b)|shall|do(?! (?:it|that|them|this|these|all)\b)|does|did|is|are|am|can|could|would|will|may|what|which|who|whose|when|where|why|how|adakah|apa|mana|bila|kenapa|siapa)\b/i;
const OTHER_THING = /\b(?:parse|read|put|fill|add|save|import|enter|key|masukkan|isi|simpan)\s+(?:in\s+)?(?:(?:a|an|the|one|my|our|this|that)\s+)?(?:new\s+)?(?:company|client|customer|syarikat)\b|\bto (?:them|their|they)\b/i;
const DO = /\b(?:parse|read|put|fill|add|save|import|enter|key|masukkan|isi|simpan)\b/i;
// The words an answer has beside the company's name.
const SAID = new Set(("parse read put fill add save import enter key masukkan isi simpan it its it's 's them they these those this that all in into to for of as at is are be do go " +
  "please pls plz sila tolong ya bola ats hyplug hy plug system sistem crm their them benefits benefit perks the a one company client customer syarikat name called under with " +
  "my our punya should use pick choose mean meant i i'm rather instead now then and la lah untuk utk ke dalam ni ini itu tu yang ok okay yes ahead sure").split(" "));

/** What "yes" may have beside it and still be a plain yes; "ok for now" and "ok that is all" are not. */
const YES_TOO = new Set("please pls plz sila tolong bola yes ya ok okay sure ahead go do it its 's them they these those this that one i to in into the ats hyplug hy plug system sistem crm benefits benefit perks ni ini itu tu la lah are is thanks thank".split(" "));

const KIND_SAID = /^(?:(?:yes|yep|no|nope|ok|okay)[\s,.!]+)?(?:(?:it'?s|it is|they'?re|they are|these are|this is|its|their|the|a|client'?s?|company'?s?)\s+)*(benefits?|perks|terms(?: of business)?|tob|t&c)[\s.!]*$/i;
/** Which of the two they are, when that is all that is said (1.270.0): "terms of business", "no, they are its benefits". */
export function kindSaid(words: string): Kind | null {
  const said = KIND_SAID.exec(words.trim().replace(/’/g, "'"))?.[1];
  return said ? (/^(?:benefits?|perks)$/i.test(said) ? "benefits" : "terms") : null;
}

/** "yes, the benefits": which they are, and to read them. */
export const saysYes = (words: string) => YES.test(words.trim());

/** yes: true reads, false leaves, null only names a company; name: the company named, "" for none. Null: an ordinary message. */
export function replyToAsk(words: string): { yes: boolean | null; name: string } | null {
  const t = words.trim().replace(/’/g, "'");
  if (NO.test(t)) return { yes: false, name: "" };
  if (!t || t.length > 120 || t.includes("?")) return null;
  const yes = YES.exec(t)?.[0], wrong = yes ? undefined : WRONG.exec(t)?.[0], rest = t.slice((yes ?? wrong ?? "").length);
  if (ASKS.test(rest)) return null;
  const said = (w: string) => SAID.has(w) || (/^thanks?$/.test(w) && !!yes && !/^ok/i.test(yes)); // "yes thanks" is yes, "ok thanks" is thanks
  const found = namesInWords(rest).filter((n) => !n.exact || (/^\p{Lu}/u.test(n.name) && !said(n.name.toLowerCase()))), named = found[0]?.name ?? "";
  const others = rest.replace(named, " ").split(/[^\p{L}\p{N}']+/u).filter(Boolean).map((w) => w.toLowerCase()), where = others.filter((w) => !said(w));
  if (where.some((w) => !COUNTRY.has(w))) return null;
  const name = [named, ...where].filter(Boolean).join(" "); // "the Singapore one", "Contoh in Singapore"
  const told = yes !== undefined || DO.test(others.join(" "));
  if (OTHER_THING.test(rest)) return null;
  if (name) return { yes: told ? true : null, name };
  const plain = DO.test(others.join(" ")) || rest.replace(/\bfor (?:this|that|the) (?:company|client|one)\b/i, "").toLowerCase().split(/[^\p{L}']+/u).every((w) => !w || YES_TOO.has(w) || YES_TOO.has(w.replace(/'s$/, "")));
  return told && !wrong && plain && !/\bfor now\b/i.test(rest) ? { yes: true, name: "" } : null;
}
