// The facts of what is kept of a client's benefits and terms, one by one
// (1.297.0): a text of many facts run together ("Sick leave: 30 days;
// Marriage leave: 12 working days") reads as lines, each with its name, and
// its figures stand out. Pure: unit tested.

/** One line: what it is of ("Sick leave"), when it says so, and what it says; `goesOn`: more of the named one before it, whose name is not said again. */
export type Fact = { name: string | null; text: string; goesOn?: true };

/** "Sick leave: ...", "Executive (E1-E3): ...", "[Plan A] ...": a name, then a space ("9:00" has none). */
const NAME = /^\[?((?:[^:;()[\]\n]|\([^()]{0,60}\)){1,120})[:\]]\s+(?=\S)/;
const BULLET = /^(?:[-–—•*·▪]|\d{1,2}[.)])\s+/;
/** Named without a word more ("Casual leave"): several of them read as one line. */
const NAME_ALONE = /^\p{Lu}[^\d:;,.]*$/u;
const NAME_ALONE_WORDS = 4;
const CURRENCY = "RM|MYR|SGD|USD|HKD|AUD|NZD|EUR|GBP|IDR|THB|PHP|VND|INR|JPY|CNY|TWD|KRW|CHF|AED";
const SIGN = String.raw`(?:US|S|HK|A|NZ|NT)?\$|[€£¥₹]`;
/** An amount and nothing it is of ("up to 60 days with a hospital stay"): it is of what the line before names. */
const AMOUNT_ALONE = new RegExp(String.raw`^(?:(?:and|or|plus|then|another|a|further|additional|extra|up to|at least|max(?:imum)?\.?|min(?:imum)?\.?|half|full)\s+)*\+?\s?(?:(?:${CURRENCY}|${SIGN})\s?)?\d`);
const amountAlone = (s: string) => AMOUNT_ALONE.test(s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()));

/** The parts of a text: apart at each "; " or new line that is not inside brackets (as benefits_parts.py joins them). */
function partsOf(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(depth - 1, 0);
    else if (ch === "\n" || (ch === ";" && depth === 0 && /^\s?$/.test(text.charAt(i + 1)))) {
      out.push(text.slice(start, i));
      start = i + 1;
      depth = 0;
    }
  }
  out.push(text.slice(start));
  return out.map((p) => p.trim().replace(BULLET, "")).filter(Boolean);
}

/** A line's name, if it has one, and the rest. */
export function factOf(line: string): Fact {
  const m = NAME.exec(line);
  return m?.[1] ? { name: m[1].trim(), text: line.slice(m[0].length) } : { name: null, text: line };
}

const nameAlone = (s: string) => NAME_ALONE.test(s) && s.split(/\s+/).length <= NAME_ALONE_WORDS;

/**
 * A text's facts in its own order; benefits it only names, one after the other, as one line. A name said again
 * on the next line ("Breaks: 1 hour unpaid", "Breaks: 15 minutes paid", as Bola writes them since 1.298.0) stands once.
 */
export function factsOf(text: string | null | undefined): Fact[] {
  const out: Fact[] = [];
  let names = false;
  let of: string | null = null; // the name the lines are under
  for (const part of partsOf(text ?? "")) {
    const last = out.at(-1);
    const alone = nameAlone(part);
    const fact = factOf(part);
    if (alone && names && last) last.text += ` · ${part}`;
    else if (of !== null && (fact.name ? fact.name.toLowerCase() === of : amountAlone(part))) out.push({ name: null, text: fact.text, goesOn: true });
    else {
      out.push(fact);
      of = fact.name?.toLowerCase() ?? null;
    }
    names = alone;
  }
  return out;
}

const NUMBER = String.raw`\d+(?:,\d{2,3})*(?:\.\d+)?`;
const UNIT = String.raw`(?:days?|weeks?|months?|years?|hours?|hrs?|times|hari|minggu|bulan|tahun|jam)`;
const FIGURE = new RegExp([
  String.raw`(?:\b(?:${CURRENCY})|${SIGN})\s?${NUMBER}(?:[–-]${NUMBER})?(?:\s?(?:k|mil(?:lion)?|m)\b)?`,
  String.raw`\b${NUMBER}(?:\s?(?:-|–|to)\s?${NUMBER})?\s?%`,
  String.raw`\b${NUMBER}(?:\s?(?:-|–|to)\s?${NUMBER})?[\s-](?:(?:consecutive|calendar|working|business)\s){0,2}${UNIT}\b`,
].join("|"), "gi");

/** A text in pieces, its figures (amounts, percentages, days, months) apart so they can stand out. */
export function figuresIn(text: string): { text: string; figure: boolean }[] {
  const out: { text: string; figure: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(FIGURE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), figure: false });
    out.push({ text: m[0], figure: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), figure: false });
  return out;
}
