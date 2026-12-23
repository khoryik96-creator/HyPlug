// The names a recruiter's words, a pasted text or a file's name may give a
// client's benefits (1.256.0). These are only names to look for: which
// company is meant is told by the agency's own (findBenefitsCompany.ts).
// Pure: unit tested.
import { benefitSpans, HEADING, kindsIn, plainForms } from "./benefitsKinds";
import { leadIn } from "./benefitsSpot";
import { BUSINESS_BENEFITS, KIND_OF_STAFF, LEGAL, PLAIN, PLAIN_BESIDE, STAFF, wordKind } from "./ordinaryWords";

/**
 * A name in the words, and how it is said. for: as the company ("for X",
 * "X's benefits", "company: X", or nothing but X), so a name HyPlug does not
 * know is told and nothing else is picked. of: something of X's, which may
 * be a person's ("Siti's list"). by: in passing ("Siti from X sent this").
 * exact: an everyday word where a name belongs ("for Pick", "for managers"):
 * only a company of exactly that name. doubt: who sent it, or who it was
 * talked about with, may not be the client ("Dana sent this"). unsure: what
 * else is said may make it another company's ("same as X", "insurer X", "X's
 * competitor"), so it is offered, never picked. told: in passing, but where
 * a company belongs ("from X"), so one HyPlug does not know is told too; in
 * a pasted text, a line of its own "for X", so one HyPlug knows is picked.
 */
export type Named = { name: string; cue: "for" | "of" | "by"; exact?: true; doubt?: true; unsure?: true; told?: true };

type Token = { w: string; at: number; end: number; ends?: true };
const BREAK = "¦";
/** The words of a text, with 's, : and other breaks as tokens of their own; ends: a break that ends what is said, as , . ? and a new line do. */
function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.replace(/’/g, "'").matchAll(/'s\b|[\p{L}\p{N}&](?:[\p{L}\p{N}&.-]|'(?!s\b))*|:|[^\s\p{L}\p{N}]|\n/gu)) {
    const w = m[0], at = m.index;
    if (/^(?:'s|:)$/i.test(w)) { out.push({ w: w.toLowerCase(), at, end: at + w.length }); continue; }
    if (!/^[\p{L}\p{N}&]/u.test(w)) { out.push({ w: BREAK, at, end: at + w.length, ...(/[,.;!?\n]/.test(w) ? { ends: true } : {}) }); continue; }
    const word = w.replace(/[.-]+$/, "");
    out.push({ w: word, at, end: at + word.length });
    if (word !== w && word.length > 3) out.push({ w: BREAK, at: at + word.length, end: at + w.length, ends: true }); // a full stop, not "Sdn." or "A."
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

/** Words that also end a company's name ("Contoh Pay"), though they may be said of its benefits too. */
const ENDS_A_NAME = /^(?:pay|base|basic|cover|share|day|page|section|sheet|table|form|copy|image|photo|draft|record|office|factory|warehouse|plant|site|branch|account|jobs?|help|free)$/i;
/** Whether the word at i is plainly said with a name, and no part of it: "Contoh warehouse staff", "Contoh part 1". */
const plainAt = (ts: Token[], i: number) => PLAIN.has(low(ts[i])) || PLAIN_BESIDE.has(low(ts[i])) || (KIND_OF_STAFF.has(low(ts[i])) && STAFF.has(low(ts[i + 1]))) || (low(ts[i]) === "part" && /^\d/.test(ts[i + 1]?.w ?? ""));
type Run = { from: number; to: number };
/**
 * The runs of words that may be names: words of their own, with the common
 * ones beside them ("Contoh Dental Group"), and any everyday word after them
 * that is not plainly said of the benefits: "Swift Travel" is not Swift. In a
 * list, "dental RM300" after a name is its first item, not a part of the
 * name; items: the words that name a benefit.
 */
function runsOf(ts: Token[], list: boolean, items?: (i: number) => boolean): Run[] {
  let runs: Run[] = [];
  /** Whether an everyday word at i goes on with the name that began at from. */
  const goesOn = (i: number, from: number) => {
    const t = ts[i], w = low(t);
    if (!t || (isCapital(ts[from]) && !isCapital(t))) return false; // "Swift travel": said with the name, so it leaves a doubt (odd)
    if (/^(?:One|Two|Three|First|Next)$/.test(t.w)) return true;
    if (kindOf(t) !== "everyday" || (plainAt(ts, i) && !(ENDS_A_NAME.test(w) && isCapital(t) && !STAFF.has(low(ts[i + 1]))))) return false;
    return !list || BUSINESS_BENEFITS.has(w) || !(items?.(i) || /^(?:\d|rm\b|s\$|allowance|claim|leave|subsid|card$|plan$|cover)/i.test(ts[i + 1]?.w ?? ""));
  };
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
      // "for Contoh Hospital, AL 14": in capitals and with nothing more, a part of its name.
      if (list && BUSINESS_BENEFITS.has(low(n)) && itemAhead(to) && !(isCapital(t) && isCapital(n) && ts[to + 1]?.ends)) break;
      const joins = n?.w === "&" && ["own", "common"].includes(kindOf(ts[to + 1]));
      if (k !== "own" && k !== "common" && !isLegal(n) && !joins && !(n?.w === BREAK && low(ts[to + 1]) === "m" && ts[to + 2]?.w === BREAK && isLegal(ts[to + 3]))
        && !(low(n) === "m" && isLegal(ts[to + 2])) && !(n?.w === BREAK && low(ts[to - 1]) === "m" && isLegal(ts[to + 1])) && !goesOn(to, i)) break;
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

const NOT = /^(?:not|no|never|don't|dont|doesn't|isn't|aren't|wasn't|jangan|bukan|tak|tidak|except|exclud(?:e|es|ing)|ignore|skip)$/i;
/** "not for X", "don't put it in X", "instead of X": X is not the company. "not X but Y", and "not sure if it is X", say no such thing of Y and X. */
function isOut(ts: Token[], { from }: Run): boolean {
  for (let i = from - 1; i >= 0 && !ts[i]?.ends && !/^(?:but|tapi|tetapi)$/.test(low(ts[i])); i--) {
    const next = low(ts[i + 1]);
    if (NOT.test(low(ts[i])) ? !/^(?:sure|certain|only|just)$/.test(next) : (low(ts[i]) === "instead" && next === "of") || (low(ts[i]) === "rather" && next === "than")) return true;
  }
  return false;
}
const PROVIDER = /^(?:insurers?|insurance|insurans|takaful|brokers?|underwrit\w+|tpa|administrators?|providers?|operators?|vendors?|panels?|clinics?)$/i;
/** "insurer X", "insurance from X", "Broker - X", "X (insurance broker)": who provides a benefit, not whose it is. */
function provides(ts: Token[], { from, to }: Run): boolean {
  let i = from - 1;
  while (i >= 0 && !ts[i]?.ends && /^(?:¦|:|is|the|by|from|with|our|their)$/.test(low(ts[i]))) i--;
  return PROVIDER.test(low(ts[i])) || (ts[to]?.w === BREAK && !ts[to].ends && [to + 1, to + 2].some((j) => PROVIDER.test(low(ts[j]))));
}

const ODD_SMALL = new Set("same than without unless except besides against between his her macam seperti another other".split(" "));
const isPlain = (ts: Token[], i: number, t = ts[i]) => !t || plainAt(ts, i) || PUT.test(t.w) || isLegal(t) || isGrade(t.w) || ["break", "other"].includes(kindOf(t)) || (kindOf(t) === "small" && !ODD_SMALL.has(low(t)));
const TAKEN_BACK = /^(?:no|nope|nah|sorry|oops|wait|actually|bukan|salah|wrong)$/i;
const RELATED = /^(?:clients?|customers?|suppliers?|contractors?)$/;
const FROM = new Set("from dari at kat di is 's but tapi".split(" "));
/**
 * What else is said of a name. unsure: something that is not plainly about
 * putting a client's benefits in, in the same part of the sentence ("same as
 * X", "use the X template"), or taken back after it ("for X? no, Y"). told:
 * named where a company belongs, or as a name in capitals. isItem: words of
 * the list itself, passed over.
 */
function doubtsOf(ts: Token[], runs: Run[], r: Run, isItem: (i: number) => boolean = () => false): Pick<Named, "unsure" | "told"> {
  const named = (i: number) => runs.some((x) => i >= x.from && i < x.to);
  let from = r.from, to = r.to;
  while (from > 0 && !ts[from - 1]?.ends) from--;
  while (to < ts.length && !ts[to]?.ends) to++;
  const odd = ts.slice(from, to).some((_, k) => !named(from + k) && !isItem(from + k) && (!isPlain(ts, from + k) || (from + k < r.from && low(ts[from + k]) === "if"))); // "not sure if it is X"
  const cut = BUSINESS_BENEFITS.has(low(ts[r.to])) && [BREAK, ":"].includes(low(ts[r.to + 1])); // "Contoh Clinic, AL 14, …"
  const back = ts.some((t, i) => i > r.to && !!ts[i - 1]?.ends && TAKEN_BACK.test(t.w) && runs.some((x) => x.from > i));
  const person = /^(?:from|dari|at|kat|di)$/.test(low(ts[r.to])) && named(r.to + 1); // "Siti from Contoh"
  // "Contoh's customer", "a client of Contoh"
  const theirs = (low(ts[r.to]) === "'s" && RELATED.test(low(ts[r.to + 1]))) || (low(ts[r.from - 1]) === "of" && RELATED.test(low(ts[r.from - 2])));
  const inTeam = ["in", "within"].includes(low(ts[r.to])) && /^(?:team|company|office|department|group)$/.test(low(ts.slice(r.to + 1).find((t) => !PASSED.has(low(t))))); // "for unity in the team"
  const told = !person && (FROM.has(low(ts[r.from - 1])) || isCapital(ts[r.from]) || ts.every((_, i) => named(i) || isPlain(ts, i)));
  return { ...(odd || cut || back || theirs || inTeam ? { unsure: true as const } : {}), ...(told ? { told: true as const } : {}) };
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
    const cue = isOut(ts, r) || provides(ts, r) ? null : cueOf(ts, r, list);
    return cue ? [{ name: nameOf(text, ts, r), ...cue, ...doubtsOf(ts, runs, r) }] : [];
  });
  // Nothing but the name (and putting it in): "Northwind", "northwind pls parse".
  const only = names.length === 1 && names[0]?.cue === "by" && !names[0].doubt && runs.length === 1
    && ts.every((t, i) => (runs[0] && i >= runs[0].from && i < runs[0].to) || t.w === BREAK || PUT.test(t.w) || /^(?:pls|plz|please|this|these|it|in|to|into|ats|hyplug|offers?|gives?|ni|ini|hq|\d+)$/i.test(t.w));
  // "Northwind and Bluewater": both are said the same way.
  runs.forEach((r, i) => {
    const next = names[i + 1], here = names[i], after = runs[i + 1];
    if (here && next && after && names.length === runs.length && /^(?:and|&|dan|or|atau|¦)$/.test(low(ts[r.to])) && after.from === r.to + 1 && next.cue === "by") next.cue = here.cue;
  });
  return sorted([...names.map((n) => (only ? { ...n, cue: "for" as const } : n)), ...exactNames(text, ts, runs)]);
}
/** The names the words say are not the company: "not for X", so X is not picked on its own page either. */
export function namesRuledOut(words: string): string[] {
  const text = words.trim().slice(0, 300).replace(/’/g, "'"), ts = tokensOf(text);
  return runsOf(ts, false).filter((r) => isOut(ts, r)).map((r) => nameOf(text, ts, r));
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
  const text = plainForms(words).replace(/’/g, "'"), ts = tokensOf(text), spans = benefitSpans(text);
  const inSpan = (i: number) => spans.some(([a, b]) => (ts[i]?.at ?? -1) >= a && (ts[i]?.at ?? b) < b), runs = runsOf(ts, true, inSpan);
  const inRun = (i: number) => runs.some((r) => i >= r.from && i < r.to);
  const isItem = ts.map((t, i) => !inRun(i) && (/^\d/.test(t.w) || /^rm\d/i.test(t.w) || inSpan(i)));
  const first = isItem.indexOf(true), last = isItem.lastIndexOf(true), listed = (i: number) => first >= 0 && i >= first;
  // Before the list: one name there is the company, however it is put.
  const led = lead ? namesInWords(lead) : [], before = led.some((n) => !n.exact) ? [] : runs.filter((r) => r.to <= (first < 0 ? ts.length : first));
  const head = [...led, ...before.flatMap((r): Named[] => {
    const cue = isOut(ts, r) || provides(ts, r) ? null : cueOf(ts, r, true);
    return cue ? [{ name: nameOf(text, ts, r), ...cue, ...doubtsOf(ts, runs, r, listed) }] : [];
  })];
  const own = head.filter((n) => !n.exact);
  if (own.length === 1 && own[0] && !own[0].doubt) own[0].cue = "for";
  const after = first < 0 ? [] : runs.filter((r) => r.from > last).flatMap((r): Named[] => {
    const prev = ts[r.from - 1], isFor = FOR.has(low(prev)), alone = (low(prev) === BREAK || isFor) && [BREAK, undefined].includes(ts[r.to]?.w);
    // The one item it is said with: "GHS (Litware)", "medical card Litware" and "parking at Contoh building" say who provides it. After more of them ("GHS GPA Litware", "GHS RM100k from Litware") it may be either.
    let from = r.from;
    while (from > 0 && !ts[from - 1]?.ends) from--;
    const item = text.slice(ts[from]?.at, ts[r.from]?.at), kinds = (t: string) => /\b(?:gym|parking)\b/i.test(t) || kindsIn(t).some((k) => /^(?:insurance|outpatient|hosp)$/.test(k));
    const itsOwn = !isFor && from < r.from && kinds(item.replace(/^.*\d\S*/s, "")), one = !/\d/.test(item) && kindsIn(item).length < 2;
    const cue = isOut(ts, r) || provides(ts, r) || (itsOwn && one) ? null : cueOf(ts, r, true);
    if (!cue) return [];
    const said = cue.cue === "by" ? alone && isCapital(ts[r.from]) : alone || isCapital(ts[r.from]) || LABEL.has(low(prev)) || low(prev) === "is";
    const maybe = itsOwn || (!isFor && from < r.from && kinds(item) && /^(?:from|by|at|with|via|¦)$/.test(low(prev)));
    // "…, GHS, Litware": the client, or the insurer when it is not the page's company.
    const doubt = prev?.w === BREAK && text[prev.at] === "," && kinds(text.slice(ts[last]?.at, ts[last]?.end)) && !/\d/.test(ts[last]?.w ?? "");
    return [{ name: nameOf(text, ts, r), cue: said ? "for" : "by", ...doubtsOf(ts, runs, r, (i) => i <= last), ...(maybe ? { unsure: true as const } : {}), ...(doubt ? { doubt: true as const } : {}) }];
  });
  const exact = exactNames(text, ts, runs).filter((n) => !head.some((h) => h.name === n.name));
  return sorted([...head, ...after, ...exact]);
}

const LEGAL_LINE = /\b(?:sdn\.?\s*bhd|bhd|berhad|pte\.?\s*ltd|ltd|plc|inc|llp|gmbh)\b/i;
const CALLS_IT = /\b(?:company|client|customer|syarikat|klien)\s*(?:name)?\s*(?:is\b|[:=-])/i;
/** A paste's lines that may say whose it is: its first and last, and any with a legal name; an email's subject too, but not who sent it to whom. */
function linesNaming(text: string): { l: string; head: boolean; end: boolean }[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /\p{L}/u.test(l) && !/^(?:from|to|cc|sent|date)\s*:/i.test(l));
  return lines.map((l, i) => ({ l, head: i < 4, end: i === 0 || i === lines.length - 1 })).filter(({ l }, i) => l.length <= 160 && (i < 12 || i >= lines.length - 8 || LEGAL_LINE.test(l)));
}
/**
 * The companies a pasted text names itself, the best first. clear: hints
 * said as whose benefits they are: "X - Employee Benefits", "benefits from
 * X", "Company: X", X's legal name on a line that is no item, or X alone on
 * top. The rest are only named in it ("Working at X", "for X", a signature).
 */
function namesOfText(text: string): { n: Named; clear: boolean }[] {
  const found = linesNaming(text).flatMap(({ l, head, end }, at) => {
    const line = l.replace(/’/g, "'"), ts = tokensOf(line), runs = runsOf(ts, false), whole = runs[0];
    const titled = head && l.length <= 90 && !/\t/.test(l) && HEADING.test(l), alone = at === 0 && l.length <= 60 && !/[\d:,.!?]/.test(l) && whole?.from === 0 && whole.to === ts.length;
    return runs.flatMap((r) => {
      const name = nameOf(line, ts, r), cue = isOut(ts, r) || provides(ts, r) ? null : cueOf(ts, r, true), legal = isLegal(ts[r.to - 1]);
      // On a list's own line ("GHS with X"), a name is not the client's.
      if (!cue || (!(titled && (cue.cue === "for" || kindsIn(line).length === 0)) && kindsIn(line.replace(name, " ")).length > 0)) return [];
      const { unsure } = doubtsOf(ts, runs, r), clear = !unsure && (titled || legal || alone || (cue.cue === "for" && CALLS_IT.test(line)));
      const told = !unsure && end && cue.cue === "for"; // "for X" as a line of its own: X's when HyPlug knows it, and nothing when it does not ("for Muslim staff")
      if (!clear && !isCapital(ts[r.from]) && !FOR.has(low(ts[r.from - 1]))) return [];
      return [{ n: { name, cue: "by" as const, ...(unsure ? { unsure } : {}), ...(told ? { told } : {}) }, clear, rank: clear ? (titled ? 0 : legal ? 1 : 2) : 3 }];
    });
  });
  return found.sort((a, b) => a.rank - b.rank).filter(({ n }, i) => found.findIndex((m) => m.n.name.toLowerCase() === n.name.toLowerCase()) === i);
}
/** The companies a pasted text says it is about, as hints, the best first. */
export const namesInHeading = (text: string): string[] => namesOfText(text).filter((f) => f.clear).map((f) => f.n.name).slice(0, 3);
/** Other names in a pasted text, that may be one of the agency's companies: enough to ask. One HyPlug does not know may be anything ("dinner at Genting"). */
export const namesInPassing = (text: string): Named[] => namesOfText(text).filter((f) => !f.clear).map((f) => f.n).slice(0, 4);

function namesOfFile(file: string): Named[] {
  const base = file.replace(/\.[a-z0-9]+$/i, "").replace(/_+|(?<=\p{L})-(?=\p{L})/gu, " ").replace(/(?<=\s)-(?=\s)/g, "|"), ts = tokensOf(base).map((t) => (t.w === BREAK ? { ...t, ends: true as const } : t)), runs = runsOf(ts, false);
  return runs.map((r) => ({ name: nameOf(base, ts, r), cue: "by" as const, ...doubtsOf(ts, runs, r) })).slice(0, 3);
}
/** The companies a file's name names, as hints: "Northwind Benefits 2027.pdf". */
export const namesInFile = (file: string): string[] => namesOfFile(file).filter((n) => !n.unsure).map((n) => n.name);
/** Those it may name in passing: "Benefits - Litware GHS plan.pdf". */
export const namesInFilePassing = (file: string): Named[] => namesOfFile(file).filter((n) => n.unsure);
