// The conditions kept with a client's terms (the notes: a line for each), in
// their own order, neighbours of a kind under one word: Fee, Payment,
// Replacement or refund (1.297.0). The word only says where to look; every
// line stays as it was written. Pure: unit tested.

export type Conditions = { about: string; lines: string[] };

const OTHER = "Other";
const FEE = "Fee";
/** What a line is about, the first that fits. */
const ABOUT: [string, RegExp][] = [
  ["Replacement or refund", /\breplac|(?<!non-)\brefund|\bcredit note|\bguarantee\b/i],
  ["Tax", /\b(?:SST|GST|VAT|tax(?:es)?)\b/i],
  ["Introductions", /\bintroduc|\bre-?(?:engag|hir|employ)|\b(?:reject|declin)ed\b|\breferr|\bownership\b|\bthird part/i],
  ["Payment", /\bdue\b|\binvoic|\boverdue\b|\blate pay|\binterest\b|\binstal|\bdeposit|\bretainer|\bpayable (?:with|up|on|by|in)|\bpayments? (?:to|terms?|with|is|are|by|must|shall)|\bpaid (?:with|by)/i],
  ["Contract staff", /\b(?:contract|temporary|temp) (?:staff|worker|role|placement|hire)|\bmark-?up\b|\bpayroll\b/i],
  ["Cancellation", /\bcancel|\bwithdraw/i],
  ["The agreement", /\bagreement\b|\bnotice\b|\bexpir|\brenew|\bconfidential|\bexclusivity\b|\bexclusive (?:basis|mandate|assignment)/i],
  [FEE, /\bfees?\b|\bsalar|\bremuneration\b|\bpackage\b|\bdiscount/i],
];
const BULLET = /^[-–—•*·▪]\s*/;
/** A line that goes on from the one before (a figure, a small letter), and the few words of its own that say it does not. */
const GOES_ON = /^[(\d\p{Ll}]/u;
const FEE_FIRST = /^(?:\w+ )?fees?\b/i;

function aboutOf(line: string, before: string | undefined): string {
  const found = ABOUT.find(([, re]) => re.test(line))?.[0];
  // "2nd month: 50% of the fee", under the refunds, is about the refunds.
  if (before && GOES_ON.test(line) && (!found || (found === FEE && !FEE_FIRST.test(line)))) return before;
  return found ?? OTHER;
}

export function conditionsOf(notes: string | null | undefined): Conditions[] {
  const out: Conditions[] = [];
  for (const raw of (notes ?? "").split("\n")) {
    const line = raw.trim().replace(BULLET, "");
    if (!line) continue;
    const last = out.at(-1);
    const about = aboutOf(line, last?.about);
    if (last?.about === about) last.lines.push(line);
    else out.push({ about, lines: [line] });
  }
  return out;
}
