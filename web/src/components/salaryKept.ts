// What is saved of a call's salary (1.307.1, the owner's ask): nothing about
// it holds a call back. What was typed a moment ago is read first; then the
// figures are kept as they stand, points to check or not. What is no figure
// (wording with none in it, something else typed in a figure's box) goes to
// Salary notes as typed, and the profile keeps the figure it has. A range the
// wrong way round is turned round.
import { PAY_PERIOD } from "../labels";
import { CS, ES, withPayTalk } from "./callSorting";
import { CURRENCIES } from "./currencies";
import { sameBody } from "./forms";
import { isFigure, plainAmount, type SalaryFormState } from "./salaryFormState";
import { currentFigure, currentWords, expectedFigure, expectedWords } from "./salaryOnCall";
import { salaryAsk, type SalaryPart, withReading, wordsToRead, workOut } from "./salaryReading";
import { CURRENT, EXPECTED } from "./screeningRebase";

/** The salary as it is saved. */
export interface KeptSalary {
  salary: SalaryFormState;
  /** Whose words went to Salary notes, as they are no figure. */
  noted: SalaryPart[];
  /** Salary notes were full: their oldest words are left out. */
  cut: boolean;
}

/** How long Save waits for the wording typed last to be read. */
export const READ_FIRST_MS = 5000;
/** The most Salary notes take (contracts/modules/candidates.yaml). */
export const NOTES_MOST = 10_000;

/** What people write for a currency that can only be one. */
const MARKS: Record<string, string> = { RM: "MYR", RMB: "CNY", NTD: "TWD", RP: "IDR", "S$": "SGD", "US$": "USD", "HK$": "HKD", "€": "EUR", "£": "GBP" };
/** Written with "$": the one chosen is meant, else US dollars, as the wording is read. */
const DOLLARS = ["USD", "SGD", "AUD", "HKD", "NZD", "CAD", "BND", "TWD"];
const TIMES: Record<string, number> = { K: 1000, M: 1_000_000, MIL: 1_000_000 };

/** The amount with the currency written beside it: "RM 8,500", "8.5k", "12 000 SGD". */
const MONEY = /^([^\d.,]*?)\s*(\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*)\.?\s*(?:(k|mil|m)(?![a-z]))?\s*([^\d.,]*)$/i;

/**
 * A figure as people type one in its box: "8,500", "8.5k", "RM 8500", "8500,50" (a decimal comma), "15.000.000". The
 * amount is "" for an empty box; null for what is no figure, or in no currency HyPlug knows.
 */
export function typedMoney(value: string, currency: string): { amount: string; currency: string } | null {
  const chosen = currency.trim().toUpperCase();
  const code = MARKS[chosen] ?? chosen;
  if (!value.trim()) return { amount: "", currency: code };
  const [before = "", figure = "", times = "", after = ""] = MONEY.exec(value.trim())?.slice(1).map((t) => (t as string | undefined)?.trim().toUpperCase()) ?? [];
  const said = [before, after].filter(Boolean).map((t) => MARKS[t] ?? (t === "$" ? DOLLARS.includes(code) ? code : "USD" : CURRENCIES.includes(t) ? t : ""));
  const digits = plainAmount(figure).replace(/^\d{1,3}(\.\d{3}){2,}$/, (t) => t.replaceAll(".", "")).replace(/^(\d+),(\d{1,2})$/, "$1.$2").replace(/^0+(?=\d)/, "");
  const amount = times ? String(Math.round(Number(digits) * (TIMES[times] ?? 1) * 100) / 100) : digits;
  const kept = said[0] ?? code;
  return isFigure(amount) && /^[A-Z]{3}$/.test(kept) && said.every((c) => c === kept) ? { amount, currency: kept } : null;
}

const taken = (f: SalaryFormState, keys: (keyof SalaryFormState)[]): Partial<SalaryFormState> => Object.fromEntries(keys.map((k) => [k, f[k]]));
/** What stands in a figure's box and is no figure, as it reads: "MYR 8500 nett per month (basic only)". */
const asTyped = (currency: string, typed: string, period: SalaryFormState["currentPeriod"], words: string) =>
  `${currency.trim().toUpperCase()} ${typed} per ${PAY_PERIOD[period]}`.trim() + (words ? ` (${words})` : "");

/** One salary as it is saved, and the words of it that are no figure (""). `had`: what the profile has. */
interface Saved { part: Partial<SalaryFormState>; words: string }

function savedCurrent(f: SalaryFormState, had: SalaryFormState): Saved {
  // Only wording typed on this call is noted: never the profile's own, beside a figure emptied by hand.
  const words = currentWords(f).trim() === currentWords(had).trim() ? "" : (f.currentDescription ?? "").trim();
  const typed = typedMoney(f.currentAmount, f.currentCurrency);
  if (!typed) return { part: { ...taken(had, CURRENT), currentNeedsReview: false }, words: asTyped(f.currentCurrency, f.currentAmount.trim(), f.currentPeriod, words) };
  const part = { currentAmount: typed.amount, currentCurrency: typed.currency, currentNeedsReview: false };
  // No figure: none is kept. (An emptied wording clears its salary, read already or not.)
  if (!typed.amount || (f.currentNeedsReview && !currentWords(f).trim())) return { part: { ...part, currentAmount: "", currentDescription: "" }, words };
  if (!f.currentNeedsReview) return { part, words: "" };
  // The figure it had stays, with the wording that one came from.
  const same = sameBody(currentFigure({ ...f, ...part }), currentFigure(had));
  return { part: { ...part, currentDescription: same ? had.currentDescription : undefined }, words };
}

function savedExpected(f: SalaryFormState, had: SalaryFormState): Saved {
  const words = expectedWords(f).trim() === expectedWords(had).trim() ? "" : (f.expectedDescription ?? "").trim();
  const from = typedMoney(f.expectedMin, f.expectedCurrency);
  const to = typedMoney(f.expectedMax, (from?.amount && from.currency) || f.expectedCurrency);
  if (!from || !to || (from.amount && to.amount && from.currency !== to.currency)) {
    const typed = [f.expectedMin, f.expectedMax].map((t) => t.trim()).filter(Boolean).join(" - ");
    return { part: { ...taken(had, EXPECTED), expectedNeedsReview: false }, words: asTyped(f.expectedCurrency, typed, f.expectedPeriod, words) };
  }
  // "To" alone is the one figure, and a range the wrong way round is turned round, but for a "to" the profile had
  // below a "from" typed on the call: that one is over.
  const over = !!from.amount && Number(to.amount) < Number(from.amount) && f.expectedMax === had.expectedMax && f.expectedMin !== had.expectedMin;
  const [low = "", high = ""] = [from.amount, over ? "" : to.amount].filter(Boolean).sort((a, b) => Number(a) - Number(b));
  const part = { expectedMin: low, expectedMax: high, expectedCurrency: (from.amount ? from : to).currency, expectedNeedsReview: false };
  if (!low || (f.expectedNeedsReview && !expectedWords(f).trim())) return { part: { ...part, expectedMin: "", expectedMax: "", expectedDescription: "" }, words };
  if (!f.expectedNeedsReview) return { part, words: "" };
  const same = sameBody(expectedFigure({ ...f, ...part }), expectedFigure(had));
  return { part: { ...part, expectedDescription: same ? had.expectedDescription : undefined }, words };
}

/** The salary as it can always be saved, over what the profile has. */
export function keptSalary(f: SalaryFormState, had: SalaryFormState): KeptSalary {
  const [current, expected] = [savedCurrent(f, had), savedExpected(f, had)];
  // Words the notes have already (typed there too, or a sorted call's) are not written in twice.
  const fresh = (words: string) => (f.salaryNotes?.includes(words) ? "" : words);
  const notes = withPayTalk(f.salaryNotes, new Map([[CS, fresh(current.words)], [ES, fresh(expected.words)]]));
  const cut = !!notes && notes.length > NOTES_MOST;
  return {
    salary: { ...f, ...current.part, ...expected.part, calculationPending: false,
      ...(notes === undefined ? {} : { salaryNotes: cut ? `…${notes.slice(1 - NOTES_MOST)}` : notes }) },
    noted: [...(current.words ? ["current" as const] : []), ...(expected.words ? ["expected" as const] : [])],
    cut,
  };
}

/** The wording not read yet, read now: as it stands when that takes too long, or fails. */
async function readNow(f: SalaryFormState, was?: SalaryFormState): Promise<SalaryFormState> {
  const words = wordsToRead(f, was);
  if (!(words.current + words.expected).trim()) return f;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => { resolve(null); }, READ_FIRST_MS); });
  const r = await Promise.race([workOut(salaryAsk(words, f)).catch(() => null), late]);
  clearTimeout(timer);
  return r ? { ...f, ...withReading(f, r, was).patch } : f;
}

/** The salary as Save sends it (`updateCall`: only what is typed on it is read). */
export async function settledSalary(f: SalaryFormState, had: SalaryFormState, updateCall: boolean): Promise<KeptSalary> {
  return keptSalary(f.calculationPending ? await readNow(f, updateCall ? had : undefined) : f, had);
}

/** What is said of it once saved ("": all of it was a figure). */
export const notedLine = ({ noted, cut }: Pick<KeptSalary, "noted" | "cut">) =>
  (noted.length > 0 ? ` No figure could be read from the ${noted.join(" and ")} salary: what you typed is in Salary notes.` : "")
  + (cut ? " Salary notes were full, so their oldest words were left out." : "");
