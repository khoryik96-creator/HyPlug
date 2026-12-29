// What goes to the AI with an email, and how its answer comes back: names,
// email addresses, phone numbers, amounts, links and fields become
// placeholders (⟦1⟧, ⟦2⟧…; ⟦NAME⟧ the person it is to, ⟦ME⟧ the sender), and
// are put back, as they were, in what the AI writes. So the AI never sees
// pay or contact details, and the email keeps its fields and links.
import { escapeHtml } from "../clientEmail/richText";
import { CURRENCIES, CURRENCY_NAMES, CURRENCY_SHORT, CURRENCY_SIGNS } from "../currencies";

export interface Names {
  /** The person it is to (their full name). */
  them?: string;
  /** The person sending. */
  me?: string;
  /** Other people the email names (candidates in a shortlist, those it goes to). */
  others?: string[];
  /** What the greeting names (⟦NAME⟧) when not their first name: "[First name]" in an email to each of many. */
  greet?: string;
}

/** What each ⟦n⟧ stands for, as HTML. */
export type Held = Map<string, string>;

// An amount with its currency, before or after it, by code, sign or name. Held
// back too much does no harm (it is put back as it was), so any country's word
// for money counts; but three figures or more by a code: "PHP 8" is a language.
const any = (words: string[]) => words.map((w) => w.replace(/[$.]/g, "\\$&")).join("|");
const CODES = any([...CURRENCIES, ...CURRENCY_SHORT]);
const SIGNS = any(CURRENCY_SIGNS);
const NAMES = any(CURRENCY_NAMES);
const FIGURE = String.raw`(?:\d{1,3}(?:[ \u00a0]\d{3})+|\d[\d,.'’]*\d\d)(?!\d)\s?(?:k\b)?`;

const PATTERNS = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, // email addresses
  /\bhttps?:\/\/[^\s<>"']+/gi, // links
  new RegExp(String.raw`(?:\b(?:RM|MYR|SGD|USD|IDR|S\$)|${SIGNS})\s?\d[\d,]*(?:\.\d+)*\s?k?\b`, "gi"), // money
  new RegExp(String.raw`\b(?:${CODES})\s?${FIGURE}`, "gi"), // ...by any code: "KWD 900", "Rp 15.000.000"
  new RegExp(String.raw`(?<![\d.,])${FIGURE}\s?(?:(?:${CODES})\b|${SIGNS}|(?:[a-z]+\s){0,2}(?:${NAMES})s?(?![a-z]))`, "gi"), // ...before it: "900 KWD", "950 swiss francs"
  /\+?\d[\d\s-]{7,}\d/g, // phone numbers
  /\b\d[\d,.]*\s?k\b|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b(?!(?:19|20)\d\d\b)\d{4,}\b/gi, // amounts (not years)
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A placeholder for raw text (the same text, the same placeholder). */
function holdBack(held: Held, raw: string): string {
  const html = escapeHtml(raw);
  for (const [k, v] of held) if (v === html) return k;
  const key = `⟦${String(held.size + 1)}⟧`;
  held.set(key, html);
  return key;
}

/**
 * Plain text with the private parts held back as placeholders. Said aloud
 * (spoken), a name's words are held in any case: the speech reader may write
 * "nurul" for Nurul.
 */
export function maskText(text: string, held: Held, names: Names = {}, { spoken = false } = {}): string {
  let out = text;
  const hold = (raw: string) => holdBack(held, raw);
  for (const re of PATTERNS) out = out.replace(re, (m) => hold(m));
  // A name comes back exactly as it was written: the whole name (in any
  // case) and each word of it where it starts with a capital, as names do
  // ("Will", not "will"; "Owner" of "Demo owner", not "the owner").
  // ⟦NAME⟧ is only the first name of the person it is to, ⟦ME⟧ only the
  // sender's whole name: the AI uses them for the greeting and sign-off.
  const swap = (text: string, flags: string, to: (m: string) => string) => {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(text)}(?![\\p{L}\\p{N}])`, `g${flags}u`), to);
  };
  const people: [string, "them" | "me" | "other"][] = [
    ...(names.them?.trim() ? [[names.them.trim(), "them"] as [string, "them"]] : []),
    ...(names.me?.trim() ? [[names.me.trim(), "me"] as [string, "me"]] : []),
    ...(names.others ?? []).filter((n) => n.trim()).map((n) => [n.trim(), "other"] as [string, "other"]),
  ];
  // Longest first, so a whole name goes before its words.
  people.sort((a, b) => b[0].length - a[0].length);
  for (const [name, who] of people) swap(name, "i", (m) => (who === "me" && m === name ? "⟦ME⟧" : hold(m)));
  const first = names.them?.trim().split(/\s+/)[0];
  for (const [name] of people) {
    for (const word of name.split(/\s+/).filter((w) => w.length > 1)) {
      swap(word, "i", (m) => (m === first || (spoken && m.toLowerCase() === first?.toLowerCase()) ? "⟦NAME⟧"
        : !spoken && m[0] === m[0]?.toLowerCase() ? m : hold(m)));
    }
  }
  return out;
}

// An amount said in words, as the server hides it from the AI (its
// platform/redact/numbers.go; change both together): a run of English or
// Malay number words, a range or a decimal included, that SCALE or TEN_UP
// finds an amount in; or Chinese numerals, 几 ("some") among them: with 百, 千,
// 万 or 亿 ("八千五", "十几万", "二十多万", "千多"), before an English or Malay
// scale ("三点五k"), a decimal, or two and more ("二十五"); or with no count
// where it can be nothing but an amount ("百万", "百来万", "千来块", "万把块").
// Small ones ("two months"), and words that hold a numeral (一起, 一点,
// 万一, 几个, 千万不要), stay, to read.
const JOINER = String.raw`\s+(?:and|to|or|dan|hingga|sampai|atau|ke)\s+|\s*-\s*|\s+`;
const NUMBER_WORD = "seventeen|thirteen|fourteen|eighteen|nineteen|fifteen|sixteen|thousand|hundred|million|billion|" +
  "seventy|twenty|thirty|eleven|twelve|eighty|ninety|forty|fifty|sixty|three|seven|eight|grand|" +
  String.raw`quarter|a\s+half|half|point|zero|four|five|nine|one|two|six|ten|k|` +
  "perpuluhan|sembilan|setengah|delapan|sepuluh|sebelas|seratus|seribu|sejuta|kosong|empat|tujuh|lapan|belas|puluh|koma|" +
  "ratus|ribu|juta|satu|tiga|enam|lima|dua";
const HAN = "零〇一二两兩三四五六七八九十廿卅几幾";
const HAN_SCALE = "百千万萬亿億";
const HAN_ABOUT = "多来來余餘";
const HAN_COUNT = `(?:[${HAN}点點半]*[一二两兩三四五六七八九十廿卅几幾][${HAN}点點半]*|[${HAN}]*[十廿卅][${HAN_ABOUT}])`;
const HAN_BARE = String.raw`百[万萬亿億]+|[百千万萬][来來余餘把](?:[${HAN_SCALE}块塊元蚊]|\s*k\b)`;
const SAID = new RegExp(`${HAN_COUNT}[${HAN_SCALE}](?:[${HAN}${HAN_SCALE}点點半]|[${HAN_ABOUT}][${HAN_SCALE}])*|` +
  String.raw`${HAN_COUNT}\s*(?:k|grand|hundred|thousand|million|ratus|ribu|juta)\b|` +
  `[百千万萬][二两兩三四五六七八九几幾多][${HAN}${HAN_SCALE}]*|${HAN_BARE}|[${HAN}]+[点點][${HAN}]+|[${HAN}]{2,}|` +
  String.raw`\b(?:${NUMBER_WORD})(?:(?:${JOINER})(?:${NUMBER_WORD}))*\b`, "gi");
const SCALE = /\b(?:hundred|thousand|million|billion|grand|k|ratus|seratus|ribu|seribu|juta|sejuta)\b|[〇一-龥]/i;
// Without such a word: ten or more ("twenty six", "lapan belas"), a decimal
// ("eight point five"), or small ones side by side ("eight five", for 8,500).
const SMALL = "(?:zero|one|two|three|four|five|six|seven|eight|nine|" +
  "kosong|satu|dua|tiga|empat|lima|enam|tujuh|lapan|delapan|sembilan)";
const TEN_UP = new RegExp(String.raw`\b(?:ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|` +
  String.raw`(?:twen|thir|for|fif|six|seven|eigh|nine)ty|sepuluh|sebelas|belas|puluh)\b|` +
  String.raw`\b${SMALL}(?:\s+(?:point|perpuluhan|koma)\s+|\s*-\s*|\s+)${SMALL}\b`, "i");

/**
 * Every number still in a masked text held back as well, in figures or words:
 * what was said aloud may name pay plainly ("an allowance of 600", "lapan
 * ribu", "八千五"). Placeholders stay as they are.
 */
export function maskNumbers(text: string, held: Held): string {
  return text
    .replace(SAID, (m) => (SCALE.test(m) || TEN_UP.test(m) ? holdBack(held, m) : m))
    // Not inside a placeholder or a number already held ("⟦12⟧"); after a comma or full stop, yes ("is,600").
    .replace(/(?<![⟦\d])(?<!\d[.,])\d(?:[\d,.:]*\d)?(?!\d*⟧)/g, (m) => holdBack(held, m));
}

/** The editor's HTML as plain text (paragraphs apart), private parts held back. */
export function maskHtml(html: string, held: Held, names: Names = {}): string {
  const doc = new DOMParser().parseFromString(`<div id="m">${html}</div>`, "text/html");
  const root = doc.getElementById("m");
  if (!root) return "";
  // Fields and links go back exactly as they were (their look, their target).
  const keep = (el: Element) => {
    const key = `⟦${String(held.size + 1)}⟧`;
    held.set(key, el.outerHTML);
    el.replaceWith(doc.createTextNode(key));
  };
  root.querySelectorAll("span[data-field]").forEach(keep);
  root.querySelectorAll("a[href]").forEach(keep);
  root.querySelectorAll("br").forEach((br) => { br.replaceWith(doc.createTextNode("\n")); });
  root.querySelectorAll("p, div, li, h1, h2, h3, h4, blockquote").forEach((el) => { el.append(doc.createTextNode("\n\n")); });
  const text = (root.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return maskText(text, held, names);
}

/** What the AI wrote, as the editor's HTML, with every placeholder put back. */
export function unmask(text: string, held: Held, names: Names = {}): string {
  const first = names.them?.trim().split(/\s+/)[0] ?? "";
  const back = (s: string) => escapeHtml(s)
    .replace(/⟦(\d+)⟧/g, (m) => held.get(m) ?? m)
    .replace(/⟦NAME⟧/g, escapeHtml(names.greet ?? (first || "there")))
    .replace(/⟦ME⟧/g, escapeHtml(names.me?.trim() ?? ""));
  return text.trim().split(/\n{2,}/).map((p) => `<p>${back(p).replace(/\n/g, "<br>")}</p>`).join("");
}

/** A subject line with its placeholders put back, as text. */
export function unmaskSubject(text: string, held: Held, names: Names = {}): string {
  const div = document.createElement("div");
  div.innerHTML = unmask(text, held, names);
  return (div.textContent || "").trim();
}
