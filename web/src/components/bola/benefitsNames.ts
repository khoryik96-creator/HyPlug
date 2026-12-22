// The names a recruiter's words, a pasted text or a file's name may give a
// client's benefits (1.256.0). These are only names to look for: which
// company is meant is told by the agency's own (findBenefitsCompany.ts).
// Pure: unit tested.
import { benefitSpans, HEADING, kindsIn, plainForms } from "./benefitsKinds";
import { leadIn } from "./benefitsSpot";
import { BUSINESS_BENEFITS, LEGAL, wordKind } from "./ordinaryWords";

/**
 * A name in the words, and how it is said. for: as the company ("for X",
 * "X's benefits", "company: X", or nothing but X), so a name HyPlug does not
 * know is told and nothing else is picked. of: something of X's, which may
 * be a person's ("Siti's list"). by: in passing ("Siti from X sent this").
 * exact: an everyday word where a name belongs ("for Pick", "for managers"):
 * only a company of exactly that name. doubt: who sent it, or who it was
 * talked about with, may not be the client ("Dana sent this").
 */
export type Named = { name: string; cue: "for" | "of" | "by"; exact?: true; doubt?: true };

type Token = { w: string; at: number; end: number };
const BREAK = "¦";
/** The words of a text, with 's, : and other breaks as tokens of their own. */
function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.replace(/’/g, "'").matchAll(/'s\b|[\p{L}\p{N}&](?:[\p{L}\p{N}&.-]|'(?!s\b))*|:|[^\s\p{L}\p{N}]|\n/gu)) {
    const w = m[0], at = m.index;
    if (/^(?:'s|:)$/i.test(w)) { out.push({ w: w.toLowerCase(), at, end: at + w.length }); continue; }
    if (!/^[\p{L}\p{N}&]/u.test(w)) { out.push({ w: BREAK, at, end: at + w.length }); continue; }
    const word = w.replace(/[.-]+$/, "");
    out.push({ w: word, at, end: at + word.length });
    if (word !== w && word.length > 3) out.push({ w: BREAK, at: at + word.length, end: at + w.length }); // a full stop, not "Sdn." or "A."
  }
  return out;
}

const low = (t: Token | undefined) => t?.w.toLowerCase() ?? BREAK;
const isLegal = (t: Token | undefined) => LEGAL.has(low(t)) && low(t) !== "the";
const isGrade = (w: string) => /^[a-z]{1,2}\d{1,2}(?:-[a-z]{0,2}\d{1,2})?$/i.test(w);
const isCapital = (t: Token | undefined) => /^\p{Lu}/u.test(t?.w ?? "");
const kindOf = (t: Token | undefined) => (!t || /^(?:¦|:|'s)$/.test(t.w) ? "break" : /\d/.test(t.w) || !/\p{L}{2}/u.test(t.w) ? "other" : wordKind(t.w));
/** "Z Mobile": one letter, and any word in capitals. */
const letterName = (t: Token, next: Token | undefined) => /^[B-HJ-Z]$/.test(t.w) && isCapital(next) && ["everyday", "common"].includes(kindOf(next));
/** "4X", "7-Contoh", "88", "Z" or "A." before a name: never an amount, a year, a number of days or a grade. */
const beginsName = (t: Token, next: Token | undefined, before: Token | undefined) => (/^\d{1,2}[a-z]$/i.test(t.w) && !/[ks]$/i.test(t.w)) || /^\d-\p{L}{3,}$/u.test(t.w)
  || (/^\d{1,3}$/.test(t.w) && kindOf(next) === "own" && !isGrade(t.w) && ["break", "small"].includes(kindOf(before)) && !/^(?:rm|myr|sgd|usd)$/.test(low(before))) || (/^\p{Lu}$/u.test(t.w) && t.w !== "I" && kindOf(next) === "own") || letterName(t, next);

type Run = { from: number; to: number };
/**
 * The runs of words that may be names: words of their own, with the common
 * ones beside them ("Contoh Dental Group"). In a list, "dental RM300" after
 * a name is its first item, not a part of the name.
 */
function runsOf(ts: Token[], list: boolean): Run[] {
  let runs: Run[] = [];
  const itemAhead = (i: number) => {
    let j = i;
    while (BUSINESS_BENEFITS.has(low(ts[j]))) j++;
    return /^(?:\d|rm\b|s\$|¦|:|&$|and$|dan$|up$|for$|cover|card|claim|plan|leave|allowance)/i.test(ts[j]?.w ?? BREAK);
  };
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    if (!t || (kindOf(t) !== "own" && !beginsName(t, ts[i + 1], ts[i - 1]))) continue;
    let from = i, to = letterName(t, ts[i + 1]) ? i + 2 : i + 1;
    for (; to < ts.length && to - i < 7; to++) {
      const n = ts[to], k = kindOf(n);
      if (list && BUSINESS_BENEFITS.has(low(n)) && itemAhead(to)) break;
      const joins = n?.w === "&" && ["own", "common"].includes(kindOf(ts[to + 1]));
      if (k !== "own" && k !== "common" && !isLegal(n) && !joins && !(n?.w === BREAK && low(ts[to + 1]) === "m" && ts[to + 2]?.w === BREAK && isLegal(ts[to + 3]))
        && !(low(n) === "m" && isLegal(ts[to + 2]))) break;
    }
    // "digest Northwind's": small letters before a name in capitals are no part of it.
    while (from + 1 < to && !isCapital(ts[from]) && /^\p{L}/u.test(ts[from]?.w ?? "") && ts.slice(from + 1, to).some((x) => isCapital(x) && kindOf(x) === "own")) from++;
    // "Asia Contoh", "for Family Store": the capitals before it, up to where the name begins.
    while (from > (runs.at(-1)?.to ?? 0) && isCapital(ts[from]) && isCapital(ts[from - 1]) && !BUSINESS_BENEFITS.has(low(ts[from - 1]))
      && (kindOf(ts[from - 1]) === "common" || (kindOf(ts[from - 1]) === "everyday" && FOR.has(low(ts[from - 2]))))) from--;
    runs.push({ from, to });
    i = to - 1;
  }
  // "Next Step Sdn Bhd", "Quality First Sdn Bhd": ordinary words are a name when a legal form ends them.
  ts.forEach((t, i) => {
    if (!isLegal(t) || isLegal(ts[i - 1]) || runs.some((r) => i >= r.from && i < r.to)) return;
    let from = i, to = i;
    for (let own = false; i - from < 5 && !own; from--) {
      const w = ts[from - 1], k = kindOf(w), said = low(w);
      if (k === "break" || k === "other" || (k === "small" && !isCapital(w)) || PASSED.has(said) || FOR.has(said) || TO.has(said) || (PUT.test(said) && !FOR.has(low(ts[from - 2])))) break;
      own = k === "own";
    }
    while (isLegal(ts[to])) to++;
    if (from < i) runs = [...runs.filter((r) => r.to <= from || r.from >= to), { from, to }];
  });
  return runs.sort((a, b) => a.from - b.from);
}

const FOR = new Set("for into onto untuk utk bagi".split(" "));
const TO = new Set("to ke in dalam".split(" "));
const LABEL = new Set("company client customer syarikat klien pelanggan name called named".split(" "));
const PASSED = new Set("the a an our my new is of : - for".split(" "));
const BENEFITS = /^(?:benefits?|perks?|faedah|manfaat)$/i;
const PUT = /^(?:parse|put|fill|update|save|add|key|enter|load|import|upload|record|store|insert|include|attach|input|move|copy|masuk|masukkan|isi|isikan|kemaskini|simpan|tambah)$/i;
const NOT_IT = new Set("not vs versus than unlike like by against compared same except insured".split(" "));
const WITH = new Set("with via through".split(" "));
const COMPARING = /^(?:compared?|comparing|similar|same|match(?:es)?|insur\w*)$/i;
const SENT = new Set("sent said says told gave shared forwarded emailed wants wanted asked hantar kata".split(" "));
const BETWEEN = new Set("new latest updated current full employee employees staff company hr salary and & 2 :".split(" "));

/** How a run is said, by the words around it; null when it is said not to be the company ("like Bluewater", "insured by …"). */
function cueOf(ts: Token[], { from, to }: Run, list: boolean): Pick<Named, "cue" | "doubt"> | null {
  let i = from - 1, label = false;
  while (i >= 0 && (PASSED.has(low(ts[i])) || LABEL.has(low(ts[i])))) {
    if (LABEL.has(low(ts[i]))) label = true;
    if (low(ts[i]) === "for") return { cue: "for" };
    i--;
  }
  const before = low(ts[i]);
  if (NOT_IT.has(before) || (list && before === "under") || (WITH.has(before) && (list || ts.slice(0, i).some((t) => COMPARING.test(t.w))))) return null;
  if (WITH.has(before)) return { cue: "by", doubt: true };
  if (label || FOR.has(before) || BENEFITS.test(before) || before === "under") return { cue: "for" };
  if (TO.has(before) && ts.slice(0, i).some((t) => PUT.test(t.w))) return { cue: "for" };
  let j = to;
  const possessive = low(ts[j]) === "'s";
  if (possessive) j++;
  while (BETWEEN.has(low(ts[j])) || /^(?:19|20)\d\d$/.test(low(ts[j]))) j++;
  if (BENEFITS.test(low(ts[j])) || /^(?:punya|kepunyaan)$/.test(low(ts[j]))) return { cue: "for" };
  if (possessive) return { cue: "of" };
  return SENT.has(low(ts[to])) && before !== "from" && before !== "dari" ? { cue: "by", doubt: true } : { cue: "by" };
}

const nameOf = (text: string, ts: Token[], r: Run) => text.slice(ts[r.from]?.at, ts[r.to - 1]?.end).replace(/\s+/g, " ").trim();
const ORDER = { for: 0, of: 1, by: 2 };
/** Each name once, those said as the company first. */
const sorted = (names: Named[]) => names.filter((n, i) => names.findIndex((m) => m.name.toLowerCase() === n.name.toLowerCase()) === i)
  .sort((a, b) => ORDER[a.cue] - ORDER[b.cue] || Number(!!a.exact) - Number(!!b.exact));

/** Everyday words where a name belongs: "for Pick", "Pick's benefits", or nothing but "Pick". */
function exactNames(text: string, ts: Token[], taken: Run[]): Named[] {
  const can = (i: number) => ["everyday", "common"].includes(kindOf(ts[i])) && !/^(?:system|sistem)$/.test(low(ts[i])) && !taken.some((r) => i >= r.from && i < r.to);
  const out: Named[] = [], add = (from: number, to: number) => { out.push({ name: nameOf(text, ts, { from, to }), cue: "for", exact: true }); };
  const words = ts.filter((t) => t.w !== BREAK);
  if (words.length <= 4 && words.some((w) => can(ts.indexOf(w))) && !words.some((w) => PUT.test(w.w)) && ts.every((t, i) => t.w === BREAK || can(i) || (i === 0 && low(t) === "the"))) add(0, ts.length);
  ts.forEach((t, i) => {
    if (FOR.has(low(t)) && can(i + 1)) { let to = i + 2; while (can(to) && to - i < 4 && isCapital(ts[to])) to++; add(i + 1, to); }
    if (can(i) && isCapital(t) && (BENEFITS.test(low(ts[i + 1])) || (ts[i + 1]?.w === "'s" && BENEFITS.test(low(ts[i + 2]))))) add(i, i + 1);
  });
  return out;
}

/** The names in the words with a paste, those said as the company first. */
export function namesInWords(words: string, list = false): Named[] {
  const text = words.trim().slice(0, 300).replace(/’/g, "'"), ts = tokensOf(text), runs = runsOf(ts, list);
  const names = runs.flatMap((r): Named[] => {
    const cue = cueOf(ts, r, list);
    return cue ? [{ name: nameOf(text, ts, r), ...cue }] : [];
  });
  // Nothing but the name (and putting it in): "Northwind", "northwind pls parse".
  const only = names.length === 1 && names[0]?.cue === "by" && !names[0].doubt && runs.length === 1
    && ts.every((t, i) => (runs[0] && i >= runs[0].from && i < runs[0].to) || t.w === BREAK || PUT.test(t.w) || /^(?:pls|plz|please|this|these|it|in|to|into|ats|hyplug|offers?|gives?|ni|ini|hq|\d+)$/i.test(t.w));
  // "Northwind and Bluewater": both are said the same way.
  runs.forEach((r, i) => {
    const next = names[i + 1], here = names[i], after = runs[i + 1];
    if (here && next && after && names.length === runs.length && /^(?:and|&|dan|¦)$/.test(low(ts[r.to])) && after.from === r.to + 1 && next.cue === "by") next.cue = here.cue;
  });
  return sorted([...names.map((n) => (only ? { ...n, cue: "for" as const } : n)), ...exactNames(text, ts, runs)]);
}
/** Whether the words are little more than a company's name: a hint that what is pasted is its benefits. */
export const saysCompany = (names: Named[]) => names.some((n) => n.cue === "for" && !n.exact);

/**
 * A typed list's names: before its first item ("X: AL 14", "X gives …",
 * "please add to X: …") and after its last ("…, EPF 13% X", "… for X", X on
 * a line of its own). Names among the items are an insurer's or a panel's.
 */
export function namesInTyped(words: string): Named[] {
  const { lead } = leadIn(words);
  const text = plainForms(words).replace(/’/g, "'"), ts = tokensOf(text), runs = runsOf(ts, true), spans = benefitSpans(text);
  const inRun = (i: number) => runs.some((r) => i >= r.from && i < r.to);
  const isItem = ts.map((t, i) => !inRun(i) && (/^\d/.test(t.w) || /^rm\d/i.test(t.w) || spans.some(([a, b]) => t.at >= a && t.at < b)));
  const first = isItem.indexOf(true), last = isItem.lastIndexOf(true);
  // Before the list: one name there is the company, however it is put.
  const led = lead ? namesInWords(lead) : [], before = led.some((n) => !n.exact) ? [] : runs.filter((r) => r.to <= (first < 0 ? ts.length : first));
  const head = [...led, ...before.flatMap((r): Named[] => {
    const cue = cueOf(ts, r, true);
    return cue ? [{ name: nameOf(text, ts, r), ...cue }] : [];
  })];
  const own = head.filter((n) => !n.exact);
  if (own.length === 1 && own[0] && !own[0].doubt) own[0].cue = "for";
  const after = first < 0 ? [] : runs.filter((r) => r.from > last).flatMap((r): Named[] => {
    const cue = cueOf(ts, r, true), alone = (low(ts[r.from - 1]) === BREAK || FOR.has(low(ts[r.from - 1]))) && [BREAK, undefined].includes(ts[r.to]?.w);
    // "GHS Litware", "panel clinic Contoh": who provides it.
    if (!cue || (r.from === last + 1 && !/\d/.test(ts[last]?.w ?? "") && /^(?:insurance|outpatient)$/.test(kindsIn(ts[last]?.w ?? "")[0] ?? ""))) return [];
    const said = cue.cue === "by" ? alone && isCapital(ts[r.from]) : alone || isCapital(ts[r.from]) || LABEL.has(low(ts[r.from - 1])) || low(ts[r.from - 1]) === "is";
    return [{ name: nameOf(text, ts, r), cue: said ? "for" : "by" }];
  });
  const exact = exactNames(text, ts, runs).filter((n) => !head.some((h) => h.name === n.name));
  return sorted([...head, ...after, ...exact]);
}

const LEGAL_LINE = /\b(?:sdn\.?\s*bhd|bhd|berhad|pte\.?\s*ltd|ltd|plc|inc|llp|gmbh)\b/i;
const HEADS = /^(?:benefits?|perks?|faedah|manfaat|employees?|staff|handbook|policy|policies|summary|package|guide|overview|scheme|pekerja|kakitangan|(?:19|20)\d\d|for|of|and|&|the|our|updated?|version|v?\d+)$/i;
/** The companies a pasted text names itself, as hints, the best first: "X - Employee Benefits", a legal name on a line that is no item, or X alone on top. */
export function namesInHeading(text: string): string[] {
  const lines = text.slice(0, 4000).split(/\r?\n/).map((l) => l.trim()).filter((l) => /\p{L}/u.test(l) && !/^(?:from|to|cc|sent|date)\s*:/i.test(l)).slice(0, 12);
  const runsIn = (l: string) => { const ts = tokensOf(l); return { ts, runs: runsOf(ts, false), name: (r: Run) => nameOf(l.replace(/’/g, "'"), ts, r) }; };
  const titled = lines.slice(0, 4).filter((l) => l.length <= 90 && !/\t|\|/.test(l) && HEADING.test(l)).flatMap((l) => {
    const { ts, runs, name } = runsIn(l), rest = ts.filter((t, i) => t.w !== BREAK && !runs.some((r) => i >= r.from && i < r.to));
    return runs.filter((r) => { const cue = cueOf(ts, r, true); return cue && (cue.cue === "for" || rest.every((t) => HEADS.test(t.w))); }).map(name);
  });
  const legal = lines.filter((l) => l.length <= 120 && LEGAL_LINE.test(l)).flatMap((l) => {
    const { ts, runs, name } = runsIn(l);
    return runs.filter((r) => isLegal(ts[r.to - 1]) && cueOf(ts, r, true) && kindsIn(l.replace(/’/g, "'").replace(name(r), " ")).length === 0).map(name);
  });
  const top = lines[0] ?? "", { ts, runs, name } = runsIn(top), whole = runs[0];
  const alone = top.length <= 60 && !/[\d:,.!?]/.test(top) && whole?.from === 0 && whole.to === ts.length ? [name(whole)] : [];
  return [...new Set([...titled, ...legal, ...alone])].slice(0, 3);
}

/** The companies a file's name names, as hints: "Northwind Benefits 2027.pdf". */
export function namesInFile(file: string): string[] {
  const base = file.replace(/\.[a-z0-9]+$/i, "").replace(/_+|(?<=\p{L})-(?=\p{L})/gu, " ").replace(/(?<=\s)-(?=\s)/g, "|"), ts = tokensOf(base);
  return runsOf(ts, false).map((r) => nameOf(base, ts, r)).slice(0, 3);
}
