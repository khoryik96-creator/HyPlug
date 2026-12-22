// Which company a client's benefits are for (1.256.0): the name in the
// recruiter's words, the text or the file's name, matched with the agency's
// companies, and what is typed while Bola's card waits. Pure: unit tested;
// findBenefitsCompany.ts asks HyPlug for the companies.
import { kindsIn, leadIn } from "./benefitsSpot";

/** A company to put benefits in; detail: its city, or "the page you are on". */
export type Company = { id: string; name: string; detail?: string };
/** A name found in the words; firm: said as the company ("for X", "X's", "X benefits", or nothing but the name). */
export type Named = { name: string; firm: boolean };
const NONE: Named = { name: "", firm: false };

const LEGAL = new Set("sdn bhd berhad sendirian pte ltd limited plc inc incorporated corp corporation co llc llp gmbh bv sa ag tbk pt the".split(" "));
// Words that are never a company's name, in English and Malay.
const FILLER = new Set((
  "fill in into onto to for with from by at on the these this that those them it its of as and or up out please pls plz kindly can could can't would will shall " +
  "you u ya me my our us we i i'm help put add read parse save update upload import key enter load store record set section company client clients customer one ones " +
  "benefit benefits perks perk page form here below above is are was were be a an ats hyplug system crm thanks thank thx tq ok okay hi hello hey dear all team hr boss " +
  "now just also again only new latest updated old list lists details info information summarise summarize summary check review tidy format sort do go use take get got gives give " +
  "make pasted paste text doc document file attached attachment pdf copy scan image img photo picture screenshot whatsapp policy policies employee employees staff package " +
  "everything matrix table grade grades handbook guide overview today morning yesterday tonight year final draft version ver " +
  "masukkan masuk isi isikan kemaskini kemas simpan tolong nak mau mahu ni ini itu tu untuk kat di ke dalam bagi dan yang syarikat faedah manfaat " +
  "pekerja kemudahan sistem je la lah boleh sila").split(" "));

const tokens = (s: string) => s.replace(/[’']s\b/gi, " 's ").replace(/[^\p{L}\p{N}&.'\- ]+/gu, " ¦ ").split(/\s+/).filter(Boolean);
const isYear = (w: string) => /^(?:19|20)\d\d$/.test(w);
const isGrade = (w: string) => /^[a-z]{1,2}\d{1,2}(?:-[a-z]{0,2}\d{1,2})?$/i.test(w);
function isName(w: string): boolean {
  const l = w.toLowerCase().replace(/\.+$/g, "");
  return l !== "'s" && l !== "¦" && !FILLER.has(l) && !/\d/.test(l) && /\p{L}{2}/u.test(l) && kindsIn(w).length === 0;
}
/** "3M", "7-Eleven", "99" before a name: never an amount, a year, a number of days or a grade. */
const isFigured = (w: string, next = "") => (/^\d{1,2}[a-z]$/i.test(w) && !/[ks]$/i.test(w)) || /^\d-\p{L}{3,}$/u.test(w)
  || (/^\d{1,3}$/.test(w) && isName(next) && !/^(?:days?|hari|months?|mths?|years?|yrs?|weeks?|bulan)$/i.test(next));

/** The runs of name words in a text, at most 6 words each. */
function runs(s: string): string[] {
  const ts = tokens(s), out: string[][] = [];
  let run: string[] = [];
  const end = () => { if (run.length > 0) out.push(run); run = []; };
  ts.forEach((w, i) => {
    const next = ts[i + 1] ?? "";
    const joins = (run.length > 0 && (w === "&" || /^\(?m\)?$/i.test(w))) || (w === "U" && isName(next));
    if (isName(w) || joins || (!isYear(w) && !isGrade(w) && isFigured(w, next))) run.push(w); else end();
  });
  end();
  return out.map((r) => r.slice(0, 6).join(" ").replace(/[.&\s-]+$/, "")).filter((r) => coreOf(r) !== "");
}

const wordsOf = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w && !LEGAL.has(w));
/** A name without its legal form, case and dots: "NORTHWIND TRADING SDN. BHD." is "northwind trading". */
export const coreOf = (name: string) => wordsOf(name).join(" ");

/** The company the words with a paste name, if any. */
export function nameInWords(words: string): Named {
  const w = words.trim().slice(0, 300);
  if (!w) return NONE;
  for (const m of w.matchAll(/([^\n,;:?!]+?)\s*[’']s\b/gu)) { const n = runs(m[1] ?? "").at(-1); if (n) return { name: n, firm: true }; }
  for (const m of w.matchAll(/\b(?:for|untuk|kat|bagi|into|to)\s+([^\n,;:?!]+)/giu)) { const n = runs(m[1] ?? "")[0]; if (n) return { name: n, firm: true }; }
  for (const m of w.matchAll(/([^\n,;:?!]+?)\s+(?:benefits?|perks?|faedah|manfaat)\b/giu)) { const n = runs(m[1] ?? "").at(-1); if (n) return { name: n, firm: true }; }
  const all = runs(w), first = all[0];
  return first ? { name: first, firm: all.length === 1 && tokens(w).length <= first.split(" ").length } : NONE;
}

/** A typed list's company: in its lead-in, else "for X" at its end, else the words before the first item. */
export function nameInTyped(words: string): Named {
  const { lead } = leadIn(words);
  if (lead) return nameInWords(lead);
  const tail = /\b(?:for|untuk|kat|into|to)\s+([^,;:\n]+?)[\s?.!]*$/i.exec(words)?.[1] ?? "";
  const last = kindsIn(tail).length === 0 ? runs(tail)[0] : undefined;
  if (last) return { name: last, firm: true };
  const line = words.trim().split("\n")[0] ?? "";
  const cut = line.search(/\b(?:al|mc|hl|opd|hosp)\s*:?\s*\d|\d|,|\b(?:gives?|gets?|have|has|staff|annual|medical|leave|AL|MC|GHS|GPA|EPF)\b/i);
  return { ...nameInWords(cut < 0 ? line : line.slice(0, cut)), firm: false };
}

const LEGAL_NAME = /((?:[\p{L}\p{N}&'’.-]+\s+){1,6}(?:\(m\)\s+)?(?:sdn\.?\s*bhd|bhd|berhad|pte\.?\s*ltd|ltd|plc|inc|llp|gmbh))\b/iu;
/** The company a pasted text names itself, as a hint: a legal name in its first lines, "X - Employee Benefits", or X alone on top. */
export function nameInHeading(text: string): string {
  const lines = text.slice(0, 4000).split(/\r?\n/).map((l) => l.trim()).filter((l) => /\p{L}/u.test(l)).slice(0, 12);
  for (const l of lines) {
    const n = l.length <= 120 ? runs(LEGAL_NAME.exec(l)?.[1] ?? "").at(-1) : undefined;
    if (n) return n;
  }
  for (const l of lines.slice(0, 3)) {
    if (l.length > 90 || /\t|\|/.test(l) || !/\b(?:benefits?|perks?|faedah|manfaat)\b/i.test(l)) continue;
    const said = nameInWords(l);
    const n = said.firm ? said.name : runs(l).at(-1);
    if (n) return n;
  }
  const first = lines[0] ?? "", alone = runs(first);
  return first.length <= 60 && !/[\d:,.!?]/.test(first) && kindsIn(first).length === 0 && alone.length === 1 ? alone[0] ?? "" : "";
}

/** The company a file's name names, as a hint: "Northwind Benefits 2027.pdf". */
export const nameInFile = (file: string) => runs(file.replace(/\.[a-z0-9]+$/i, "").replace(/_+/g, " "))[0] ?? "";

/** Whether each word of a name begins a word of the company's name (whole: is one). */
export function begins(name: string, company: string, whole = false): boolean {
  const has = wordsOf(company), all = wordsOf(name);
  return all.length > 0 && all.every((w) => has.some((h) => (whole ? h === w : h.startsWith(w))));
}

/** What HyPlug found for a name: like (its look-alikes, sameName the same but for the legal form), found (its search), loose (by the first word only). */
export type Candidates = { like: (Company & { sameName: boolean })[]; found: Company[]; loose: Company[] };
/** The companies a name may mean, the one picked if it is plain, and whether they match the name (sure) or only resemble a part of it. */
export type Match = { choices: Company[]; picked: string | null; sure: boolean };

const once = (cs: Company[]) => cs.filter((c, i) => cs.findIndex((d) => d.id === c.id) === i).slice(0, 5);

/**
 * The company a name means. The same name but for the legal form wins; else
 * those whose words the name's words begin, and its look-alikes: one is
 * picked, several are a choice (the page's own is picked when among them).
 * Names said in passing (not firm) must match whole words: "Dana sent this"
 * is not Danau Foods. Anything looser is shown, never picked.
 */
export function pickCompany(name: Named, { like, found, loose }: Candidates, page?: Company): Match {
  const same = like.filter((c) => c.sameName);
  const pool = once(same.length > 0 ? same : [...found.filter((c) => begins(name.name, c.name, !name.firm)), ...like]);
  if (pool.length > 0) return { choices: pool, picked: (pool.length === 1 ? pool[0] : pool.find((c) => c.id === page?.id))?.id ?? null, sure: true };
  return { choices: once([...found, ...loose]), picked: null, sure: false };
}

const YES = /^(?:yes|yep|yeah|yup|ya|ok|okay|sure|go ahead|do it|betul|boleh)(?=$|[\s,.!-])[\s,.!-]*/i;
const NO = /^(?:(?:no|nope|nah|tak|tidak)(?:[\s,]+(?:thanks|thank you|just chat|leave it))?|cancel|just chat|leave it)[\s.!]*$/i;
/** What is typed (or said) while the card waits: yes or no, a company's name (yes: "yes, Bluewater"; "no, Bluewater" picks it), or null for an ordinary message. */
export function replyToAsk(words: string): { yes: boolean | null; name: string } | null {
  const t = words.trim();
  if (NO.test(t)) return { yes: false, name: "" };
  if (!t || t.length > 80 || t.includes("?")) return null;
  const yes = YES.exec(t)?.[0], rest = yes ? t.slice(yes.length) : t.replace(/^(?:no|nope|nah)\b[\s,.!-]*/i, "");
  const names = runs(rest), name = names[0];
  if (!name) return yes || /^(?:parse|read|put|fill|add|save|masukkan)\b/i.test(t) ? { yes: true, name: "" } : null; // "yes please", "put it in"
  if (names.length !== 1 || tokens(rest).length > name.split(" ").length + 2) return null;
  return { yes: yes ? true : null, name };
}
