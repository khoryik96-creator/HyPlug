// Bola spots a client's benefits (1.256.0): whether what was pasted, typed or
// dropped is a list of benefits, whatever the words with it, in English or
// with Malay HR words. Told by code alone, so nothing leaves the browser to
// find out: a payslip or an offer with a salary in it is never sent anywhere.
// Pure: unit tested with benefitsMessagesFixtures.ts.

/** What the text is: benefits or not; told: the words ask to put them in ("fill these benefits", "masukkan ni"). */
export type Spotted = { benefits: boolean; told: boolean };
const NOT: Spotted = { benefits: false, told: false };

const RULE = /^[\s\W_]*$/;
/** What of a text is looked at: its first 8,000 characters (a list shows in its first pages), without blank lines and rules. */
const partOf = (t: string) => t.split(/\r?\n/).filter((l) => !RULE.test(l)).join("\n").slice(0, 8000);

// The kinds of item a benefits list has. A medical claim or a leave record has
// one or two; a list of benefits has several, close together.
const KINDS: Record<string, RegExp[]> = {
  annual: [/\bannual leave\b/i, /\bcuti tahunan\b/i, /\bvacation\b/i, /\bpaid time off\b/i, /\bPTO\b/],
  sick: [/\b(?:medical|sick|mc) leave\b/i, /\bcuti sakit\b/i, /\bsick days?\b/i],
  hosp: [/\bICU\b/, /\bhospitali[sz]ation\b/i, /\bhosp\b\.?/i, /\bcuti hospital\b/i],
  outpatient: [/\bout-?patient\b/i, /\b(?:panel|dental|medical) (?:clinics?|doctors?|GPs?)\b/i, /\bklinik panel\b/i, /\bmedical\b/i, /\bperubatan\b/i,
    /\bclinics?\b/i, /\bhealth ?care\b/i, /\bhealth screening\b/i],
  insurance: [/\binsurans\w*\b/i, /\binsurance\b/i, /\btakaful\b/i, /\bgroup (?:term life|personal accident|hospitali[sz]ation)\b/i, /\bterm life\b/i,
    /\blife cover\b/i, /\bsurgical\b/i, /\bpembedahan\b/i, /\broom (?:and|&) board\b/i, /\bR&B\b/],
  dental: [/\bdental\b/i, /\boptical\b/i, /\bpergigian\b/i, /\bvision (?:care|cover|plan)\b/i, /\bspec(?:tacle)?s\b/i, /\bglasses\b/i],
  statutory: [/\b(?:epf|socso|kwsp|perkeso|cpf)\b/i, /\bEIS\b/, /\bSIP\b/],
  bonus: [/\bbonus(?:es)?\b/i, /\bAWS\b/, /\b13th (?:month|mth)\b/i, /\bgratuity\b/i, /\bincentives?\b/i, /\bcommissions?\b/i, /\b(?:stock|share) options?\b/i, /\bESO[PS]\b/],
  allowance: [/\ballowances?\b/i, /\ballce\b/i, /\belaun\b/i, /\bparking\b/i, /\bpetrol\b/i, /\bmileage\b/i, /\bper diem\b/i, /\bsubsid(?:y|ies)\b/i, /\breimburse\w*\b/i],
  otherLeave: [/\b(?:maternity|paternity|parental|childcare|adoption|compassionate|birthday|marriage|wedding|study|exam(?:ination)?|emergency|replacement|bereavement|volunteer|unpaid|prolonged illness) leave\b/i,
    /\bcuti (?:bersalin|kahwin|ehsan|isteri|kecemasan|belajar)\b/i, /\bsabbatical\b/i, /\bday off\b/i],
  work: [/\bworking hours\b/i, /\bwork(?:ing)? from home\b/i, /\bWFH\b/, /\bhybrid\b/i, /\bflexi(?:ble|-)? ?(?:hours|benefits?|ben|work\w*|time)\b/i, /\bwaktu (?:kerja|bekerja)\b/i],
  perks: [/\bwellness\b/i, /\bgym\b/i, /\bfitness\b/i, /\b(?:company|mobile) (?:laptop|phone|car)\b/i, /\b(?:free|staff) (?:lunch|meals?|snacks|parking|discounts?)\b/i,
    /\blearning (?:budget|allowance)\b/i, /\bretirement\b/i],
  preOffer: [/\b(?:reference|background|credit) checks?\b/i, /\bpre-?(?:offer|employment)\b/i, /\bmedical check-?up\b/i],
};
// Abbreviations count in capitals, or beside a number ("al 14"): "hl" in a word or "al" in a name is none.
for (const [kind, a] of Object.entries({ annual: "AL", sick: "MC", hosp: "HL", outpatient: "OPD", insurance: "GHS|GH&S|GPA|GTL" })) {
  KINDS[kind]?.push(new RegExp(`(?<![\\w-])(?:${a})(?![\\w-])`), new RegExp(`(?:\\b(?:${a})\\s*:?\\s*\\d|\\d\\s*(?:${a})\\b)`, "i"));
}
/** The kinds of benefit a text names ("al14 dental300" read as "al 14 dental 300"). */
export function kindsIn(text: string): string[] {
  const t = text.replace(/(\p{L}\p{L})(\d)/gu, "$1 $2");
  return Object.keys(KINDS).filter((k) => KINDS[k]?.some((re) => re.test(t)));
}

const HEADING = /\b(?:benefits?|perks?|faedah|manfaat|kemudahan|welfare)\b/i;

// --- What is not benefits, however many benefit words it has ------------------

// A heading or a phrase only a job ad has (the 1st and 4th by themselves, the others two together).
const AD_HEADING = /^\W*(?:(?:key |main |your |job |core )*(?:responsibilit(?:y|ies)|duties)|(?:job |minimum |key )?(?:requirements?|qualifications?)|job (?:title|description|summary|scope|purpose)|about the (?:role|job)|the role|who you are|tanggungjawab|kelayakan|keperluan pekerjaan|skop kerja)(?: and \w+| & \w+)?\s*:?\s*$/im;
const AD_LINE = /^\W*(?:you will|responsibilit(?:y|ies)|requirements?|qualifications?|duties)\s*:/im;
const AD_PHRASES = [
  /\b(?:we(?:'|’)?re hiring|we are (?:hiring|looking for|seeking)|you will be responsible|reporting to\s*:|responsible for (?:the|all|managing|daily)|what you(?:'|’)?(?: wi)?ll (?:do|need|bring)|what we(?:'|’)?(?: a)?re looking for|what we need|apply now|send (?:us )?your (?:cv|resume))\b/i,
  /^\W*(?:job title|reporting to|position|employment type|salary range)\s*:\s*\S/im,
  /\b\d\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)(?:'|’)?\s+(?:of\s+)?(?:\w+\s+){0,3}experience\b/i,
];
const CV_HEADING = /^\W*(?:(?:work(?:ing)? |professional )?experience|employment history|work history|education(?: background)?|(?:key |technical )?skills|career (?:summary|objective)|professional summary|curriculum vitae|resume|references|languages)\s*:?\s*$/im;
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,64}\.\w/;
const PHONE = /\+?6?0\d{1,2}[\s-]?\d{3,4}[\s-]?\d{3,4}/;
const YEARS = /\b(?:19|20)\d\d\s*[-–]\s*(?:(?:19|20)\d\d|present|current|now)\b/i;
const PAY = /\b(?:payslip|pay slip|net pay|gross pay|gross|basic salary|pcb|deductions|employee no)\b/gi;
// One person's pay (a candidate's package, two offers), not a rule about pay ("13% if salary RM5,000 and below").
const ONE_PAY = /(?:\b(?:rm|s\$)\s?\d[\d,.]*k?\s*(?:basic|gaji)\b|^\W*(?:current|expected|expecting|last drawn|basic|salary|gaji|package)\b[^\n]{0,20}(?:rm|s\$)\s?\d|^\W*offer\s+[a-z0-9]\b)/im;
const LETTER = /\bpleased to offer you\b|\bbasic salary (?:is|of|will be)\b/i;
const NOTES = /\b(?:interview notes?|screening (?:call|notes)|shortlist\s*[-:]|notice (?:period )?\s*:?\s*\d|minutes of)\b/i;
const DUTY = /^\W*(?:prepare|submit|maintain|handle|manage|support|process|administer|track|review|assist|ensure|coordinate|liaise|supervise|lead|perform|conduct|develop)\b/i;
const PERSON = /^\W*\d{1,2}[.)]\s+(?:\p{Lu}[\p{L}'’]+\s+){1,3}\p{Lu}[\p{L}'’]+\s*[,–-]/u;

/** An email's own lines (From:, Subject:) are passed over: HR's email is a usual way for benefits to come. */
const MAIL_LINE = /^\s*(?:>+\s*)?(?:from|sent|to|cc|bcc|subject|date)\s*:/i;
const linesOf = (t: string) => t.split("\n").map((l) => l.trim()).filter((l) => !RULE.test(l) && !MAIL_LINE.test(l));
/** Whether at least two of the lines, and this share of them, are so. */
const most = (lines: string[], so: (l: string) => boolean, share: number) => {
  const n = lines.filter(so).length;
  return n >= 2 && n >= lines.length * share;
};

/** A job ad, a CV, a payslip, one person's pay, notes or a list of people. */
function somethingElse(t: string): boolean {
  if (AD_HEADING.test(t) || AD_LINE.test(t) || AD_PHRASES.filter((re) => re.test(t)).length >= 2) return true;
  const reach = EMAIL.test(t) || PHONE.test(t), years = YEARS.test(t);
  if ((CV_HEADING.test(t) && (reach || years)) || (years && reach)) return true;
  if (new Set((t.match(PAY) ?? []).map((w) => w.toLowerCase())).size >= 3) return true;
  if (ONE_PAY.test(t) || LETTER.test(t) || NOTES.test(t)) return true;
  const lines = linesOf(t);
  return most(lines, (l) => DUTY.test(l), 0.25)
    || most(lines, (l) => PERSON.test(l) && kindsIn(l.split(/[,–-]/)[0] ?? "").length === 0, 0.6);
}

// --- How much of a list it is ---------------------------------------------------

const cells = (l: string) => l.split(/\t|\s*\|\s*| {3,}/).map((c) => c.trim()).filter(Boolean);
/** The text's items: its lines, or a short text's parts between commas. */
function itemsOf(t: string): string[] {
  const lines = linesOf(t);
  if (lines.length >= 3) return lines;
  return lines.flatMap((l) => l.split(/[,;|]|\s\+\s|\.\s+(?=[A-Z])/)).map((s) => s.trim()).filter(Boolean);
}

/** The part of the text densest in benefit items: how many kinds and items, how dense, how much of the text. */
function score(t: string) {
  const items = itemsOf(t);
  // A grade matrix: under a row of benefit names, each row of figures is an item.
  const head = items.findIndex((l) => cells(l).length >= 4 && kindsIn(l).length >= 3);
  const figures = (l: string) => {
    const cs = cells(l).slice(1);
    return cs.length >= 2 && cs.filter((c) => /\d|^[-–]$|as charged/i.test(c)).length * 2 >= cs.length;
  };
  const is = items.map((l, i) => kindsIn(l).length > 0 || (HEADING.test(l) && l.length < 60) || (head >= 0 && i > head && figures(l)));
  // The best run (Kadane's): an item adds 1, a line that is none takes 0.4 away.
  let best = { sum: 0, from: 0, to: -1 }, sum = 0, from = 0;
  is.forEach((x, i) => {
    if (sum <= 0) { sum = 0; from = i; }
    sum += x ? 1 : -0.4;
    if (sum > best.sum) best = { sum, from, to: i };
  });
  const part = items.slice(best.from, best.to + 1);
  const n = is.slice(best.from, best.to + 1).filter(Boolean).length;
  return {
    kinds: kindsIn(part.join("\n")).length, n, dense: part.length > 0 ? n / part.length : 0, share: items.length > 0 ? n / items.length : 0,
    values: part.filter((l) => /\d/.test(l)).length, headed: items.some((l) => l.length < 60 && HEADING.test(l)),
  };
}

// --- The words with it -----------------------------------------------------------

const QUESTION = /^\s*(?:hi|hey|hello|bola)?[,\s]*(?:what|how|does|do|did|is|are|can|could|should|would|will|which|who|why|when|where|any|berapa|adakah|ada|apa|bila|kenapa|mengapa|boleh|mana)\b|\?\s*$/i;
const PUT_IN = /\b(?:parse|put|fill|update|save|add|key(?:ed)?|enter|load|import|upload|record|store|masukkan|masuk|isi|isikan|kemaskini|simpan)\b/i;
const ATS = /\b(?:ats|hyplug|hy plug|system|sistem)\b/i;
// Words about a candidate, a job ad or a note. ABOUT_THEM counts only in a message typed on its own ("she sent this for Bluewater" is benefits).
const OTHER = /\b(?:candidates?|cv|resume|shortlist|interview|counter|negotiat\w*|salary|gaji|remind(?:er)?|jd|job (?:ad|description|post\w*)|(?:as a|call|screening) notes?|profile|calendar|(?:two|both|\d|job|counter)[ -]?offers?|offer letter|fit for)\b/i;
const ABOUT_THEM = /\b(?:she|he|her|his|expect(?:s|ed|ing)?|currently|current (?:package|salary|pay|employer|company))\b/i;
const TASK = /^\s*(?:remind|find|search|open|show|list|compare|draft|write|email)\b/i;

const putsIn = (words: string) => PUT_IN.test(words) || ATS.test(words);
/** Words that ask for benefits to be filled in: enough by themselves, whatever was pasted. */
const asksToFill = (w: string) => HEADING.test(w) && !TASK.test(w) && !OTHER.test(w) && (!QUESTION.test(w) || PUT_IN.test(w));

const LEAD = /^([^:\n]{1,80}?)\s*(?::|\s[-–]\s)\s*(.+)$/s;
/** A typed list's lead-in ("Contoh Logistik: AL 14, …") and the list after it; the lead-in is "" without one. */
export function leadIn(words: string): { lead: string; list: string } {
  const m = LEAD.exec(words);
  return m?.[1] && m[2] && kindsIn(m[1]).length === 0 ? { lead: m[1], list: m[2] } : { lead: "", list: words };
}

/** Whether a message typed (or said) in one go is a list of benefits. */
export function spotTyped(words: string): Spotted {
  const list = partOf(leadIn(words).list);
  if (somethingElse(list) || TASK.test(words) || OTHER.test(words) || ABOUT_THEM.test(words)) return NOT;
  const s = score(list);
  if (QUESTION.test(words) && !(PUT_IN.test(words) && s.kinds >= 3)) return NOT;
  if (s.kinds < 3 || s.share < 0.6 || (s.values < 2 && s.kinds < 4)) return NOT;
  return { benefits: true, told: putsIn(words) };
}

/**
 * Whether a pasted text (or a text file) is a client's benefits: a list of
 * them, a handbook or matrix with a good part of them, or a few under a
 * heading. With words that hint at it (a company's name alone, "put into
 * ATS") two kinds are enough, and "fill these benefits" is always believed.
 */
export function spotPaste(words: string, text: string, nameOnly = false): Spotted {
  if (asksToFill(words)) return { benefits: true, told: true };
  const body = partOf(text);
  if (OTHER.test(words) || somethingElse(body)) return NOT;
  const s = score(body);
  const list = s.kinds >= 3 && s.n >= 3 && s.dense >= 0.5 && s.share >= 0.4;
  const inLongText = s.kinds >= 5 && s.n >= 6;
  const headed = s.headed && s.kinds >= 3 && s.n >= 4;
  const hinted = (nameOnly || putsIn(words)) && s.kinds >= 2 && s.n >= 2;
  return list || inLongText || headed || hinted ? { benefits: true, told: putsIn(words) } : NOT;
}

/** What the box says beside a pasted text that waits for Send: a client's benefits need only their company. */
export const pasteHint = (text: string, mayChange: boolean): string => (mayChange && spotPaste("", text).benefits
  ? "looks like benefits: type the company, or just press Send" : "type your question about it, or just press Send");

/** The kinds of file the server reads as benefits. */
const READS = /\.(?:pdf|docx?|txt|png|jpe?g|tiff?|bmp|webp|heic)$/i;
const OTHER_FILE = /\b(?:cv|resume|curriculum|offer|payslip|pay slip|invoice|quotation|jd|job description|shortlist|nric|passport)\b/i;

/** A file by its name alone: one Bola cannot read, one that says it is something else, one that says benefits, or no telling. */
export function spotFile(name: string): "unreadable" | "other" | "benefits" | "unsaid" {
  const base = name.replace(/\.[a-z0-9]+$/i, "").replace(/_+/g, " ").normalize("NFD").replace(/\p{M}/gu, ""); // "Résumé" too
  if (!READS.test(name)) return "unreadable";
  if (HEADING.test(base)) return "benefits";
  return OTHER_FILE.test(base) ? "other" : "unsaid";
}
