// What is typed or said while Bola's card waits (1.256.0): yes, no, or the
// company. Every word must be a part of such an answer; anything else ("add
// optical RM200", "what is her notice period?") is an ordinary message.
// Pure: unit tested.
import { namesInWords } from "./benefitsNames";
import { COUNTRY } from "./ordinaryWords";

const NO = /^(?:(?:no|nope|nah|tak|tidak)(?:[\s,]+(?:thanks|thank you|just chat|leave it))?|cancel|just chat|leave it)[\s.!]*$/i;
const YES = /^(?:yes|yep|yeah|yup|ya|ok|okay|sure|go ahead|do it|betul|boleh)(?=$|[\s,.!-])[\s,.!-]*/i;
const WRONG = /^(?:no|nope|nah|tak|tidak)\b[\s,.!-]*/i;
const DO = /\b(?:parse|read|put|fill|add|save|import|enter|key|masukkan|isi|simpan)\b/i;
// The words an answer has beside the company's name.
const SAID = new Set(("parse read put fill add save import enter key masukkan isi simpan it its it's 's them they these those this that all in into to for of as at is are be do go " +
  "please pls plz sila tolong ya bola ats hyplug hy plug system sistem crm their them benefits benefit perks the a one company client customer syarikat name called under with " +
  "should use pick choose mean meant i i'm rather instead now then and untuk utk ke dalam ni ini itu tu yang ok okay yes ahead sure").split(" "));

/** yes: true reads, false leaves, null only names a company; name: the company named, "" for none. Null: an ordinary message. */
export function replyToAsk(words: string): { yes: boolean | null; name: string } | null {
  const t = words.trim().replace(/’/g, "'");
  if (NO.test(t)) return { yes: false, name: "" };
  if (!t || t.length > 120 || t.includes("?")) return null;
  const yes = YES.exec(t)?.[0], wrong = yes ? undefined : WRONG.exec(t)?.[0], rest = t.slice((yes ?? wrong ?? "").length);
  const said = (w: string) => SAID.has(w) || (/^thanks?$/.test(w) && !!yes && !/^ok/i.test(yes)); // "yes thanks" is yes, "ok thanks" is thanks
  const found = namesInWords(rest).filter((n) => !n.exact || (/^\p{Lu}/u.test(n.name) && !said(n.name.toLowerCase()))), named = found[0]?.name ?? "";
  const others = rest.replace(named, " ").split(/[^\p{L}\p{N}']+/u).filter(Boolean).map((w) => w.toLowerCase()), where = others.filter((w) => !said(w));
  if (where.some((w) => !COUNTRY.has(w))) return null;
  const name = [named, ...where].filter(Boolean).join(" "); // "the Singapore one", "Contoh in Singapore"
  const told = yes !== undefined || DO.test(others.join(" "));
  if (name) return { yes: told ? true : null, name };
  return told && !wrong ? { yes: true, name: "" } : null;
}
