// What a client's terms of business say (1.270.0): the agency's fee, the
// guarantee, when it is paid and the salary bands, and what such a document
// is called. Beside benefitsKinds.ts, which knows a list of benefits. Pure.

/** What the document is called: "Terms of Business", TOB, "Recruitment Services Agreement", "Fee schedule". */
const NAMES = String.raw`terms?\s+(?:of|and|&)\s+(?:business|conditions?|engagement|services?|trade)(?:\s+(?:agreements?|contracts?))?|t&cs?|tobs?`
  + String.raw`|(?:(?:recruitment|recruiting|staffing|agency|placement|search|head-?hunting|manpower|introduction|hiring|fees?|service)\s+){1,3}(?:services?\s+)?(?:agreements?|contracts?|terms|schedules?|structures?|proposals?)`;
export const TERMS_HEADING = new RegExp(String.raw`(?<![\p{L}\d])(?:${NAMES})(?![\p{L}\d])`, "iu");
/** "Northwind terms", "their terms:", but not "payment terms" or "in terms of". */
export const TERMS_SAID = new RegExp(String.raw`${TERMS_HEADING.source}|(?<!\b(?:in|payment|credit|short|long)[\s-])\bterms\b(?!\s+of\b)`, "iu");

const PERCENT = String.raw`(?<!\d)\d{1,2}(?:\.\d+)?\s?(?:%|per\s?cent\b)`;
const DAYS = String.raw`\d{1,3}\)?\s*(?:\w+\s+)?(?:days?|weeks?|months?|hari|bulan)\b`;
const SALARY = String.raw`(?:annual|annually|yearly|gross|basic|monthly|first[\s-]years?|1st[\s-]years?|total)\b[\w'’\s-]{0,30}\b(?:salary|salaries|remuneration|package|income|compensation|earnings|wages?)`;
const FEE = [
  new RegExp(String.raw`\bfees?\b[\s\S]{0,120}?${PERCENT}`, "i"),
  new RegExp(String.raw`${PERCENT}[^.\n]{0,60}\b(?:fees?\b|${SALARY}\b)`, "i"),
  /\bfees?\b[^.\n]{0,80}\bmonths?['’]?s?\s+(?:of\s+)?(?:(?:basic|gross|fixed)\s+)?salary\b/i,
];
/** An agency's fee, not a "professional fee" the client pays its staff back: named as one, or a share of the salary. */
const AGENCY = [
  /\b(?:recruitment|recruiting|placement|agency|search|introduction|success|contingency|retainer)\s+(?:service\s+)?fees?\b/i,
  new RegExp(String.raw`\bfees?\b[^.\n]{0,120}?${PERCENT}[^.\n]{0,60}\b${SALARY}\b`, "i"),
  new RegExp(String.raw`${PERCENT}[^.\n]{0,60}\b${SALARY}\b[^.\n]{0,60}\bfees?\b`, "i"),
];
const COVER = String.raw`(?:guarantee|replacement(?!\s+leave)|warranty|refund)`;
const GUARANTEE = [new RegExp(String.raw`\b${COVER}\b[^.\n]{0,80}?\b${DAYS}`, "i"), new RegExp(String.raw`\b${DAYS}[^.\n]{0,40}\b${COVER}\b`, "i")];
const PAYMENT = [
  new RegExp(String.raw`\b(?:payments?|payable|invoices?|paid(?!\s+(?:[\w-]+\s+){0,2}(?:leaves?|time[\s-]off|holidays?)\b))\b[^.\n]{0,80}?\b${DAYS}`, "i"),
  new RegExp(String.raw`\b${DAYS}[^.\n]{0,40}\b(?:payment|invoices?|credit|to pay)\b`, "i"),
  /\b(?:net|credit(?:\s+terms?)?)\s*:?\s?\d{1,3}\b/i,
];
/** "Below RM 60,000: 18%", a rate of its own for a salary. */
const BAND = new RegExp(String.raw`(?<!\d)(?:\d{2,3}(?:,\d{3}|k)|\d{5,6})\b[^\n%]{0,60}\b${PERCENT}`, "gi");
const any = (res: RegExp[], t: string) => res.some((re) => re.test(t));

/** What of a client's terms a text says. fee: a percentage of the salary; agency: said to be an agency's; rest: how many of the guarantee, the payment, salary bands and the document's name. */
export function termsIn(text: string): { fee: boolean; agency: boolean; rest: number; guarantee: boolean; payment: boolean; headed: boolean } {
  const guarantee = any(GUARANTEE, text), payment = any(PAYMENT, text), headed = TERMS_HEADING.test(text), bands = [...text.matchAll(BAND)].length >= 2;
  return { fee: any(FEE, text), agency: headed || bands || any(AGENCY, text), rest: [guarantee, payment, headed, bands].filter(Boolean).length, guarantee, payment, headed };
}

const ITEMS = /\b(?:(?:recruitment|placement|professional|agency|service|introduction)\s+)?fees?\b|\b(?:replacement\s+)?guarantees?(?:\s+periods?)?\b|\b(?:free\s+)?replacements?(?:\s+periods?)?\b|\b(?:credit|payment)(?:\s+terms?)?\b|\binvoices?\b|\brefunds?\b|\bwarranty\b/gi;
const HEADINGS = new RegExp(TERMS_SAID.source, "giu");
/**
 * Terms worded as benefits are, so whose they are is found the same way
 * (benefitsNames.ts): "Northwind TOB signed" as "Northwind benefits signed",
 * and "update Northwind fee to 20%" as "update Northwind annual leave to 20%".
 */
export const asBenefits = (text: string) => headed(text).replace(ITEMS, "annual leave");
/** Only what the document is called: "GHL Payment Services TOB" as "GHL Payment Services benefits". */
export const headed = (text: string) => text.replace(HEADINGS, "benefits");
/** Whether a name may have a word of terms in it: "GHL Payment Services", "Credit Guarantee Corporation". */
export const ownWord = (text: string) => [...headed(text).matchAll(ITEMS)].some(([w]) => /^\p{Lu}/u.test(w));

// "Northwind Trading Sdn Bhd ("the Client")", "Client: Northwind Trading Sdn Bhd".
const CLIENT = [
  /^[^\S\n]*(?:client|client(?:['’]s)? name|company(?: name)?|name of (?:client|company))[^\S\n]*[:|\t][^\S\n]*([^\n|\t]{3,120})/im,
  /(?:^|\band\b|\bbetween\b|\n)\s*([^\n()“”"]{3,120}?)\s*(?:\([^()\n]{0,40}\d[^()\n]{0,40}\)\s*)?,?\s*\(?\s*(?:here(?:in)?after[^“”"'\n]{0,40}|the\s+)?["“'](?:the\s+)?client["”']/i,
];
/** The name alone, of the sentence it ends: "This Agreement is made between Hunter Search and Northwind", "Our terms with Northwind". */
function nameEnding(said: string): string {
  const parties = /\bbetween\s+(.+)$/i.exec(said)?.[1];
  if (parties) return /^.*?\sand\s+(.+)$/i.exec(parties)?.[1] ?? parties;
  return /\b(?:agreements?|contracts?|terms|made|entered)\b.*?\b(?:with|for)\s+(.+)$/i.exec(said)?.[1] ?? said.replace(/^and\s+/i, "");
}
/** The client as the document names it, best first. */
export const clientsNamed = (text: string): string[] => CLIENT.flatMap((re) => { const said = re.exec(text)?.[1]; return said ? [nameEnding(said.trim())] : []; });

/** What a file's name says of terms. sure: by the document's own name; maybe: an agreement or contract of some kind. */
export function termsName(base: string): "sure" | "maybe" | null {
  if (TERMS_SAID.test(base)) return "sure";
  return /\b(?:agreements?|contracts?|fees?|rate card)\b/i.test(base) && !/\b(?:employment|tenancy|lease|sale)\b/i.test(base) ? "maybe" : null;
}
