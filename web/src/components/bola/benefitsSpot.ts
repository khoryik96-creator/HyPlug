// Bola spots a client's benefits (1.256.0): whether what was pasted, typed or
// dropped is a list of benefits, whatever the words with it, in English or
// with Malay HR words. Told by code alone, so nothing leaves the browser to
// find out: a payslip or an offer with a salary in it is never sent anywhere.
// Pure: unit tested with benefitsMessagesFixtures.ts.
import { benefitSpans, HEADING, kindsIn, kindsOf, plainForms } from "./benefitsKinds";
import { wordKind } from "./ordinaryWords";

/**
 * What the text is: benefits or not; told: the words ask to put them in
 * ("fill these benefits", "masukkan ni"); ifCompany: one person's package
 * reads the same ("Dana's package: AL 18, …"), so it is a client's benefits
 * only when a company is meant.
 */
export type Spotted = { benefits: boolean; told: boolean; ifCompany?: true };
const NOT: Spotted = { benefits: false, told: false };

const RULE = /^[\s\W_]*$/;
/** An email's own lines (From:, Subject:) are passed over: HR's email is a usual way for benefits to come. */
const MAIL_LINE = /^\s*(?:>+\s*)?(?:from|sent|to|cc|bcc|subject|date)\s*:/i;
const linesOf = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter((l) => !RULE.test(l) && !MAIL_LINE.test(l));

// --- What is not benefits, however many benefit words it has ------------------

// What a job ad says, and how much it tells: 2 is enough, so one line of a
// benefits list ("Requirements: confirmed staff") never makes it an ad.
const AD: [RegExp, number][] = [
  [/^\W*(?:key |main |your |job |core )*(?:responsibilit(?:y|ies)|duties|tanggungjawab)(?: (?:and|&) \w+)?\s*:?\s*$/im, 2],
  [/^\W*(?:responsibilit(?:y|ies)|duties|you will)\s*:\s*\S/im, 2],
  [/^\W*(?:job (?:title|description|summary|scope|purpose)|skop kerja|about the (?:role|job)|the role)\s*(?::.*)?$/im, 2],
  [/\b(?:we(?:'|’)?re hiring|we are (?:now )?(?:hiring|looking for|seeking)|(?:now|urgently|urgent) hiring|walk-?in interview|send (?:us )?your (?:cv|resume)|(?:email|whatsapp|send) (?:your )?(?:cv|resume) to|fresh grad(?:uate)?s? (?:are )?welcome)\b/i, 2],
  [/^\W*(?:(?:job |minimum |key )?(?:requirements?|qualifications?)|kelayakan|keperluan pekerjaan)\b(?: (?:and|&) \w+)?\s*(?::.*)?$/im, 1],
  [/\b(?:apply now|you will be responsible|responsible for (?:the|all|managing|daily)|reporting to\s*:)/i, 1],
  [/^\W*what you(?:'|’)?(?: wi)?ll (?:do|be doing)\b/im, 2],
  [/\bwhat (?:you(?:'|’)?(?: wi)?ll (?:need|bring)|we(?:'|’)?(?: a)?re looking for|we need)\b|\bwho you are\b/i, 1],
  [/\bwhat(?:'|’)s in it for you\b/i, 1],
  [/^\W*(?:reporting to|position|employment type|salary range)\s*:\s*\S/im, 1],
  [/\b\d\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)(?:'|’)?\s+(?:of\s+)?(?:\w+\s+){0,3}experience\b/i, 1],
];
const weight = (t: string, signs: [RegExp, number][]) => signs.reduce((n, [re, w]) => n + (re.test(t) ? w : 0), 0);

const CV_HEADINGS = [/(?:(?:work(?:ing)? |professional )?experience|employment history|work history)/, /education(?: background)?/, /(?:key |technical )?skills/,
  /(?:career (?:summary|objective)|professional summary)/, /(?:curriculum vitae|resume)/, /references/, /languages/]
  .map((re) => new RegExp(`^\\W*${re.source}\\s*:?\\s*$`, "im"));
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,64}\.\w/;
const PHONE = /\+?6?0\d{1,2}[\s-]?\d{3,4}[\s-]?\d{3,4}/;
// A CV's jobs ("2019 - present", "2015 to 2019"): two of them, or one still held. "Benefits 2026-2027" is a list's year.
const PERIODS = /\b(?:19|20)\d\d\s*(?:[-–]|to)\s*((?:19|20)\d\d|present|current|now)\b/gi;
function isCv(t: string): boolean {
  const headings = CV_HEADINGS.filter((re) => re.test(t)).length, periods = [...t.matchAll(PERIODS)];
  if (headings >= 2 && (periods.length > 0 || EMAIL.test(t) || PHONE.test(t))) return true;
  return periods.length >= 2 || periods.some((p) => !/\d/.test(p[1] ?? ""));
}

const PAYSLIP = /\b(?:payslip|pay slip|net pay|gross pay|gross|basic salary|pcb|deductions|employee no)\b/gi;
const PAID = String.raw`(?:rm|s\$|myr|sgd)\s?\d[\d,.]*k?\b`;
// One person's pay ("Current: RM8,000 basic", "Offer A - …", an offer letter), notes about a person, a meeting's agenda, an insurer's prices, or a leave record.
const PERSONAL = [
  new RegExp(String.raw`^\W*(?:current|currently|expected|expecting|last drawn|looking for|asking(?: for)?|wants?)[\s:]*(?:basic|salary|pay|package)?[\s:]*${PAID}`, "im"),
  /^\W*offer\s+[a-z0-9]\b\s*[-–:]/im, /\bpleased to offer you\b/i, /\byour (?:basic )?salary (?:is|of|will be)\b/i,
  /\b(?:interview notes?|screening (?:call|notes)|minutes of)\b/i, /^\W*shortlist\s*[-–:]/im,
  /^\W*agenda\b|\bquotation\b/im,
  /^\W*(?:my |annual |your )?leave (?:balance|record|summary)s?(?: (?:as (?:at|of|on)|for)\b.*)?\s*:?\s*$/im,
];
/** One exact amount of basic pay on a line of its own: more likely one person's package than a client's rule ("RM5,000 to RM7,000" is a client's). */
const ONE_PAY = /^\W*(?:base|basic|salary|gaji)(?: (?:salary|pay|pokok))?\s*[:–-]?\s*(?:rm|s\$|myr|sgd)?\s?(?:\d{1,3}(?:,?\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d+)?k)(?:\s*(?:\/|per|a)?\s*(?:month|mth|sebulan|p\.?m\.?))?\s*$/im;

/** A text longer than any job ad: a handbook, whose chapters on duties say nothing about the one on benefits. */
const LONG = 6000;
/** A job ad, a CV, a payslip, one person's pay or notes about one. */
function somethingElse(t: string): boolean {
  if (t.length < LONG && weight(t, AD) >= 2) return true;
  if (new Set((t.match(PAYSLIP) ?? []).map((w) => w.toLowerCase())).size >= 3) return true;
  return PERSONAL.some((re) => re.test(t)) || isCv(t);
}

// --- What a line is --------------------------------------------------------------

// Lines that name benefits but give none: a job's duty, a person, a question, what someone wants, a leave record.
const DUTY = /^\W*(?:prepare|submit|maintain|handle|manage|process|administer|track|review|assist|ensure|coordinate|liaise|supervise|lead|perform|conduct|develop|run|look after|keep|renew|monitor|calculate|compute|update|help with)\b/i;
const PERSON = /^\W*\d{1,2}[.)]\s+(?:\p{Lu}[\p{L}'’]+\s+){1,3}\p{Lu}[\p{L}'’]+\s*[,–-]/u;
const REMARK = /^\W*(?:asked|asks|wants?|likes?|prefers?|expects?|hopes?|worried|concern(?:ed)?)\b/i;
const BALANCE = /\b(?:taken|remaining|left|used|balance)\s*:?\s*\d|\d+(?:\.\d+)?\s*(?:days?\s*)?(?:taken|left|remaining|used)\b/i;
const givesNone = (l: string) => /\?\s*$/.test(l) || DUTY.test(l) || REMARK.test(l) || BALANCE.test(l) || (PERSON.test(l) && kindsIn(l.split(/[,–-]/)[0] ?? "").length === 0);

// A benefit's value on a line of its own ("Less than 2 years: 8 days", "RM300", "as charged", "Manager"): more of the item above, not another line.
const VALUE = /\d|^\W*(?:yes|no|nil|none|n\/?a|covered|provided|included|unlimited|as charged|as per|applicable|entitled|ada|tiada)\b/i;
const GRADE = /^\W*(?:non-?\s?)?(?:exec(?:utive)?s?|managers?|managerial|directors?|staff|supervisors?|officers?|senior \w+|junior \w+|grade \w+|plan \w+|gm|vp|all)\b(?:\s+(?:and|&) (?:above|below))?\W*$/i;
const isValue = (l: string) => l.length <= 70 && !EMAIL.test(l) && !PHONE.test(l) && (GRADE.test(l) || (VALUE.test(l) && l.split(/\s+/).length <= 9));

const cells = (l: string) => l.split(/\t|\s*\|\s*| {3,}/).map((c) => c.trim()).filter(Boolean);

/** A short text's items: its parts between commas, and "AL 14 MC 14 dental 300" at each benefit after a figure. */
function partsOf(lines: string[]): string[] {
  return lines.flatMap((l) => l.split(/[,;|]|\s\+\s|\.\s+(?=\p{Lu})/u)).flatMap((part) => {
    const out: string[] = [], plain = plainForms(part);
    let from = 0;
    for (const [at] of benefitSpans(plain)) if (/\d/.test(plain.slice(from, at))) { out.push(plain.slice(from, at)); from = at; }
    return [...out, plain.slice(from)];
  }).map((s) => s.trim()).filter(Boolean);
}

/** The part of some lines densest in benefits: how many kinds and items, how dense, how much of the whole. */
function score(items: string[]) {
  // A grade matrix: under a row of benefit names, each row of figures is an item.
  const plain = items.map(plainForms), kinds = plain.map((l, i) => (givesNone(items[i] ?? "") ? [] : kindsOf(l)));
  const head = items.findIndex((l, i) => (kinds[i]?.length ?? 0) >= 3 && cells(l).length >= 4);
  const figures = (l: string) => {
    const cs = cells(l).slice(1);
    return cs.length >= 2 && cs.filter((c) => /\d|^[-–]$|as charged/i.test(c)).length * 2 >= cs.length;
  };
  // 1: an item. 0: its value. -0.4: a line of something else.
  const is = items.map((l, i) => ((kinds[i]?.length ?? 0) > 0 || (HEADING.test(l) && l.length < 60) || (head >= 0 && i > head && figures(l)) ? 1 : isValue(l) ? 0 : -0.4));
  let best = { sum: 0, from: 0, to: -1 }, sum = 0, from = 0; // the best run (Kadane's)
  is.forEach((x, i) => {
    if (sum <= 0) { sum = 0; from = i; }
    sum += x;
    if (sum > best.sum) best = { sum, from, to: i };
  });
  const run = is.slice(best.from, best.to + 1), n = run.filter((x) => x === 1).length;
  const share = (of: number[]) => n / Math.max(1, of.filter((x) => x !== 0).length);
  return {
    kinds: new Set(kinds.slice(best.from, best.to + 1).flat()).size, n, dense: share(run), share: share(is),
    values: items.filter((l) => /\d/.test(l)).length, headed: items.some((l) => l.length < 60 && HEADING.test(l)),
  };
}

// --- The words with it -----------------------------------------------------------

const QUESTION = /^\s*(?:hi|hey|hello|bola)?[,\s]*(?:what|how|does|do|did|is|are|can|could|should|would|will|which|who|why|when|where|any|berapa|adakah|ada|apa|bila|kenapa|mengapa|boleh|mana)\b|\?\s*$/i;
const PUT_IN = /\b(?:parse|put|fill|update|save|add|key(?:ed)?|enter|load|import|upload|record|store|insert|include|input|extract|process|change|replace|edit|masukkan|masuk|isi|isikan|kemaskini|simpan|tambah)\b/i;
const ATS = /\b(?:ats|hyplug|hy plug|system|sistem)\b/i;
/** Words that make something else of what is pasted, or put it somewhere else: never a client's benefits to put in. */
const MAKES_OTHER = /\b(?:job (?:ad|advert|description|post\w*)s?|jd|offer letter|linkedin post|remind(?:er)?|calendar|(?:as a|call|screening|interview) notes?|note for|(?:find|search|source|shortlist|suggest|match)\b.*\b(?:candidates?|people|talents?))\b/i;
const TASK = /^\s*(?:remind|find|search|open|show|list|compare|draft|write|email|tell|explain)\b/i;
/** Words about one person. */
const ABOUT_ONE = /\b(?:candidates?|cv|resume|her|his|she|he|expect(?:s|ed|ing)?|counter(?:offer)?|negotiat\w*)\b/i;

const putsIn = (words: string) => PUT_IN.test(words) || ATS.test(words);
/** Words that ask for benefits to be filled in: enough by themselves, whatever was pasted. */
const asksToFill = (w: string) => HEADING.test(w) && !TASK.test(w) && !MAKES_OTHER.test(w) && (PUT_IN.test(w) || (!QUESTION.test(w) && !ABOUT_ONE.test(w)));

const LEAD = /^([^:\n]{1,80}?)\s*(?::|\s[-–]\s)\s*(.+)$/s;
/** A typed list's lead-in ("Contoh Logistik: AL 14, …") and the list after it; the lead-in is "" without one. "Contoh Dental: …" is a name, "Dental: …" an item. */
export function leadIn(words: string): { lead: string; list: string } {
  const m = LEAD.exec(words), named = m?.[1]?.split(/\s+/).some((w) => wordKind(w) === "own") ?? false;
  return m?.[1] && m[2] && (named || kindsIn(m[1]).length === 0) && !/\d/.test(m[1].replace(/^\d\S*/, "")) ? { lead: m[1], list: m[2] } : { lead: "", list: words };
}

// What may come before a typed list: whose it is, who says so, and putting it in. Anything else ("tell me", "explain", "looking for") is asking.
const BEFORE = new Set(("a an the this that these those it its their theirs our we us my to for of in into on at by from with and here there now just also only new latest updated " +
  "current currently recent existing is are was he she me us has have had give gives gave given giving get offer offers offered offering provide provides provided providing cover covers include includes " +
  "say says said told sent shared confirmed mentioned enjoy enjoys receive receives entitled entitlement they everyone everybody all each every per staff employee employees worker workers team " +
  "executive executives exec managers grade benefit benefits perk perks list lists detail details summary package packages salary gaji basic base pay probation notice period hr client company " +
  "customer name called hi hey hello bola please pls plz kindly ok okay yes hr's as follows below you can could what up out annual yearly year month day days months " +
  "untuk utk kat bagi beri ada adalah ini ni itu tu yang dan pekerja kakitangan staf syarikat klien faedah manfaat kemudahan tolong sila dapat baru terkini").split(" "));
const ASKING = /\b(?:send \w+ (?:this|these|the)|tell me|give me|show me|let me know|need to know|want to know|do you know|find|search|remind|draft|write|email|tell|explain|compare|difference|note|notes|calendar|reminder|jd|job|candidates?|someone|somebody|anyone|person|looking for|clients|companies|check|book|took)\b/i;
const WANTS = /\b(?:wants?|expects?|expecting|needs?|prefers?|hopes?)\b/i;
/** Whether the words before a typed list are such words, or names; before a list that is plain by itself (full), any that ask nothing. */
function leadsToList(before: string, whole: string, full: boolean): boolean {
  if (ASKING.test(before)) return false;
  if (PUT_IN.test(before)) return true;
  if (WANTS.test(before) || (/\bgets\b/i.test(whole) && !/\b(?:staff|employees?|everyone|everybody|team|workers?)\b/i.test(whole))) return false; // "Dana gets AL 14"
  if (full) return true;
  return before.split(/[,;:.\n]/).filter((s) => !/\d/.test(s)).flatMap((s) => s.toLowerCase().replace(/[’']s\b/g, "").split(/[^\p{L}'-]+/u)).filter(Boolean)
    .every((w) => BEFORE.has(w) || wordKind(w) === "own" || wordKind(w) === "common");
}

const ONE_IS = /(?<![/\p{L}])(?:she|he)(?![/\p{L}])(?!\s+(?:said|says|told|sent|shared|gave|confirmed|mentioned))/iu;
const IS_THAT = /\b(?:is|are) (?:that|this|it|these|those)\b|\b(?:vs|versus)\b|\bwhich (?:is |one )/i;
/** "What Northwind gives: AL 14, …" is a list, not a question. */
const WHAT_THEY_GIVE = /^\s*what\s+[^?:\n]{1,60}\b(?:gives?|offers?|provides?|has|have|gets?|covers?|includes?)\s*:/i;
const PAY = new RegExp(String.raw`\b(?:basic|base|salary|gaji)(?: (?:salary|pay))?\s*[:–-]?\s*(?:${PAID}|\d+(?:\.\d+)?k\b)`, "i");
/** A person's package reads like a client's: "Dana's package: …", "Dana has AL 18, …", "… basic RM8,500". */
const maybeOnes = (before: string, list: string) => PAY.test(before) || PAY.test(list)
  || (/\b(?:package|offer|has)\b/i.test(before) && before.split(/\s+/).filter(Boolean).some((w) => wordKind(w.replace(/[’']s$/, "")) === "own"));

/** Whether a message typed (or said) in one go is a list of benefits. */
export function spotTyped(words: string): Spotted {
  const plain = plainForms(words), before = plain.slice(0, benefitSpans(plain)[0]?.[0] ?? 0), { lead, list } = leadIn(words);
  const asks = PUT_IN.test(words);
  if ((QUESTION.test(words) && !asks && !WHAT_THEY_GIVE.test(words)) || ONE_IS.test(words) || (IS_THAT.test(words) && !asks)) return NOT;
  const lines = linesOf(list), parts = lines.length >= 3 && lines.every((l) => partsOf([l]).length === 1) ? lines : partsOf(lines);
  if (somethingElse(parts.join("\n"))) return NOT;
  const s = score(parts), wanted = asks || HEADING.test(lead || before);
  const few = s.kinds >= 2 && s.values >= 2 && wanted && (lead !== "" || HEADING.test(before)); // "update Bluewater benefits: AL 16, dental RM500"
  const several = s.kinds >= 3 && (s.values >= 2 || (s.kinds >= 4 && !/\blist\b/i.test(before)));
  if ((!few && !several) || s.share < 0.6 || !leadsToList(lead || before, words, s.kinds >= 4 && s.values >= 3)) return NOT;
  return { benefits: true, told: putsIn(words), ...(maybeOnes(lead || before, list) ? { ifCompany: true } : {}) };
}

/**
 * Whether a pasted text (or a text file) is a client's benefits: a list of
 * them, a handbook or matrix with a good part of them, or a few under a
 * heading. With words that hint at it (a company's name alone, "put into
 * ATS") two kinds are enough, and "fill these benefits" is always believed.
 */
export function spotPaste(words: string, text: string, nameOnly = false): Spotted {
  if (asksToFill(words)) return { benefits: true, told: true };
  if (MAKES_OTHER.test(words)) return NOT;
  const lines = linesOf(text), hint = nameOnly || putsIn(words);
  const s = score(lines.length >= 3 ? lines : partsOf(lines));
  const list = s.kinds >= 3 && s.n >= 3 && s.dense >= 0.5 && s.share >= 0.4;
  const inLongText = s.kinds >= 5 && s.n >= 6;
  const headed = s.headed && s.kinds >= 3 && s.n >= 4;
  const hinted = hint && s.kinds >= 2 && s.n >= 2;
  const body = lines.join("\n");
  if (!(list || inLongText || headed || hinted) || somethingElse(body)) return NOT;
  if (hint || !ONE_PAY.test(body)) return { benefits: true, told: putsIn(words) };
  return ABOUT_ONE.test(words) || /\bpackage\b/i.test(words) ? NOT : { benefits: true, told: false, ifCompany: true };
}

let last = { text: "", benefits: false };
/** What the box says beside a pasted text that waits for Send: a client's benefits need only their company. Asked at every key typed, so the last text's answer is kept. */
export function pasteHint(text: string, mayChange: boolean): string {
  if (last.text !== text) last = { text, benefits: spotPaste("", text).benefits };
  return mayChange && last.benefits ? "looks like benefits: type the company, or just press Send" : "type your question about it, or just press Send";
}

/** The kinds of file Bola cannot read, by their ending. Any other is tried: HyPlug tells a file by what is in it, whatever it is called. */
const CANNOT = /\.(?:xls[xmb]?|csv|tsv|ods|numbers|ppt[xm]?|key|odp|odt|rtf|pages|msg|eml|html?|json|xml|zip|rar|7z|mp[34]|m4[av]|mov|avi|wav|ogg|opus|gif|svg|exe)$/i;
const OTHER_FILE = /\b(?:cv|resume|curriculum|offer|payslip|pay slip|invoice|quotation|jd|job description|shortlist|nric|passport)\b/i;
/** A text file, whose words can be looked at here. */
export const isTextFile = (name: string) => /\.(?:txt|text|md)$/i.test(name);

/** A file by its name alone: one Bola cannot read, one that says it is something else, one that says benefits, or no telling. */
export function spotFile(name: string): "unreadable" | "other" | "benefits" | "unsaid" {
  const base = name.replace(/\.[a-z0-9]+$/i, "").replace(/_+/g, " ").normalize("NFD").replace(/\p{M}/gu, ""); // "Résumé" too
  if (CANNOT.test(name)) return "unreadable";
  if (HEADING.test(base)) return "benefits";
  return OTHER_FILE.test(base) ? "other" : "unsaid";
}
