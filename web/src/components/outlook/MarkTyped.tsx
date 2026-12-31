// The words a mail search was typed with, marked in a subject or a name:
// together where they stand together, else each of them, so a list says at a
// glance why an email is in it.
import type { ReactNode } from "react";

const LETTER = String.raw`[\p{L}\p{N}]`;
/** The signs between two words ("Finance + AI", "Head of Finance"). */
const SIGNS = String.raw`[^\p{L}\p{N}]+`;
/** How an answer's subject begins: the search leaves it out. */
const REPLY = /^\s*(?:(?:re|fw|fwd)\s*:\s*|subject:\s+)+/i;
/** In most subjects: marked only as part of the words together. */
const SMALL = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);

/** A word where it begins one, one or many (CV, CVs); a short one only whole ("it", not "items"). Chinese and Japanese have no spaces. */
function begins(word: string) {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) return word;
  const one = word.length > 2 ? word.replace(/([^s])s$/, "$1") : word;
  return `(?<!${LETTER})${one}${one.length < 3 ? `s?(?!${LETTER})` : "s?"}`;
}

/** A text's parts, those at odd places being what was typed. */
export function typedParts(text: string, search: string): string[] {
  const words = search.replace(REPLY, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return [text];
  const together = text.split(new RegExp(`(${words.map(begins).join(SIGNS)})`, "giu"));
  // An address or a website is marked only whole ("com" is no word of "Company").
  const single = new Set(search.toLowerCase().replace(/\S*[@.]\S+/g, " ").match(/[\p{L}\p{N}]+/gu) ?? []);
  const each = words.filter((word) => word.length > 1 && !SMALL.has(word) && single.has(word)).sort((a, b) => b.length - a.length);
  if (together.length > 1 || !each.length) return together;
  return text.split(new RegExp(`(${each.map(begins).join("|")})`, "giu"));
}

export function MarkTyped({ text, search }: { text: string; search: string }): ReactNode {
  return typedParts(text, search).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}
