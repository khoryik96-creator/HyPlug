// The kinds of item a client's benefits have (1.256.0), in English, with
// Malay HR words and the short forms recruiters type (AL, MC, GHS, A/L). A
// medical claim or a leave record has one or two; a list of benefits has
// several, close together. Pure.

const KINDS: Record<string, RegExp[]> = {
  // "Leave 14 days", "14 days leave", "cuti 14 hari" and a table's "Annual: 14 days" too; "medical leave: 14 days" is no annual leave.
  annual: [/\bannual leave\b/i, /\bcuti tahunan\b/i, /\b\d{1,3}\s{0,2}(?:days?|hari)['’]?\s{1,2}(?:of\s)?(?:paid\s)?(?:leave|cuti)\b/i,
    /(?<![\p{L}'’]\s{1,3})\bleave(?=\s{0,3}[:–-]?\s{0,3}\d{1,2}\s?days?\b)/iu, /\bcuti(?=\s{0,3}[:–-]?\s{0,3}\d{1,2}\s?hari\b)/i, /\bannual(?=\s{0,3}[:|–-]?\s{0,3}\d{1,2}\s?(?:days?|hari)\b)/i, /\bvacation\b/i, /\bpaid time off\b/i, /\bPTO\b/],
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
    /\bcuti (?:bersalin|kahwin|ehsan|isteri|kecemasan|belajar)\b/i, /\b(?:maternity|paternity|marriage|compassionate|bereavement|bersalin)(?=\s{0,3}[:|–-]?\s{0,3}\d)/i, /\bsabbatical\b/i, /\bday off\b/i],
  work: [/\bworking hours\b/i, /\bwork(?:ing)? from home\b/i, /\bWFH\b/, /\bhybrid\b/i, /\bflexi(?:ble|-)? ?(?:hours|benefits?|ben|work\w*|time)\b/i, /\bwaktu (?:kerja|bekerja)\b/i],
  perks: [/\bwellness\b/i, /\bgym\b/i, /\bfitness\b/i, /\b(?:company|mobile) (?:laptop|phone|car)\b/i, /\b(?:free|staff) (?:lunch|meals?|snacks|parking|discounts?)\b/i,
    /\blearning (?:budget|allowance)\b/i, /\bretirement\b/i, /\b(?:uniforms?|hostel|accommodation|meals?|lunch|laptop|transport) (?:(?:is|are) )?(?:provided|free)\b/i, /\b(?:free|company|staff|factory) (?:uniforms?|hostel|accommodation|bus|transport|trips?)\b/i,
    /\b(?:baju seragam|makan percuma)\b/i, /\b(?:overtime|ot) (?:is )?(?:paid|dibayar)\b/i],
  preOffer: [/\b(?:reference|background|credit) checks?\b/i, /\bpre-?(?:offer|employment)\b/i, /\bmedical check-?up\b/i],
};
// Abbreviations count in capitals, or beside a number ("al 14"): "hl" in a word or "al" in a name is none.
for (const [kind, a] of Object.entries({ annual: "AL", sick: "MC", hosp: "HL", outpatient: "OPD", insurance: "GHS|GH&S|GPA|GTL" })) {
  KINDS[kind]?.push(new RegExp(`(?<![\\w-])(?:${a})(?![\\w-])`), new RegExp(`(?:\\b(?:${a})\\s*:?\\s*\\d|\\d\\s*(?:${a})\\b)`, "i"));
}

/**
 * A text with its short forms as Bola knows them: "al14 dental300" is "al 14
 * dental 300", A/L, M/C and H/L are AL, MC and HL, and so are "14 days al",
 * "14 days mc" and "ghs". "Kumar a/l Rajan" is a name (son of), and stays.
 */
export const plainForms = (text: string) => text.replace(/(\p{L}\p{L})(\d)/gu, "$1 $2")
  .replace(/(?<![\p{L}\d/])(?:[ah]\/l|m\/c)(?![\p{L}\d/])/giu, (m, at: number, all: string) =>
    (/^a/i.test(m) && /\p{L} +$/u.test(all.slice(0, at)) && /^ +\p{Lu}/u.test(all.slice(at + 3)) ? m : m.replace("/", "").toUpperCase()))
  .replace(/(?<=\d\s{0,3}(?:days?|hari)\s{1,3}(?:of\s)?)(?:al|mc|hl)(?![\p{L}\d-])/giu, (m) => m.toUpperCase())
  .replace(/(?<![\p{L}\d-])(?:ghs|gtl|opd|gpa(?!\s*:?\s*[0-4]\.\d))(?![\p{L}\d-])/giu, (m) => m.toUpperCase());

/** No benefit but R&B is written without two letters together: a long paste of nothing is passed over at once. */
const mayName = (plain: string) => /[a-z]{2}|R&B/i.test(plain);
/** The kinds of benefit a text (in its plain forms) names. */
export const kindsOf = (plain: string): string[] => (!mayName(plain) ? [] : Object.keys(KINDS).filter((k) => KINDS[k]?.some((re) => re.test(plain))));
/** The kinds of benefit a text names. */
export const kindsIn = (text: string): string[] => kindsOf(plainForms(text));

const EVERY = Object.values(KINDS).flat().map((re) => new RegExp(re.source, `g${re.flags}`));
/** Where a text (in its plain forms) names a benefit: [from, to), in order, none inside another. The number beside a short form ("14 AL", "MC 14") is left out. */
export function benefitSpans(plain: string): [number, number][] {
  if (!mayName(plain)) return [];
  const found = EVERY.flatMap((re) => [...plain.matchAll(re)].map((m): [number, number] => {
    const before = /^\d\s*(?=[a-z&]+$)/i.exec(m[0])?.[0].length ?? 0, after = /\s*:?\s*\d$/.exec(m[0])?.[0].length ?? 0;
    return [m.index + before, m.index + m[0].length - after];
  })).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  for (const s of found) if (s[0] >= (out.at(-1)?.[1] ?? 0)) out.push(s);
  return out;
}

/** Words that head a list of benefits. */
export const HEADING = /\b(?:benefits?|perks?|faedah|manfaat|kemudahan|welfare)\b/i;
