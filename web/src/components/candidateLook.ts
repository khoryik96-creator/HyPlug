// The candidate page's colours: the banner by status (availability), the
// column on its right by work authorization; and the figures it shows.
import type { Candidate, Compensation, Schemas } from "../api/client";
import { PAY_PERIOD } from "../labels";

export type Availability = Schemas["CandidateAvailability"];
type WorkAuth = Schemas["WorkAuthorization"];

/** bg and edge: the banner and its line; ink: the status's words on white. */
export const AVAILABILITY: Record<Availability, { label: string; bg: string; edge: string; ink: string }> = {
  looking: { label: "Looking out", bg: "#FFF3B0", edge: "#C9A227", ink: "#6B5200" },
  passive: { label: "Passive", bg: "#CDEFC8", edge: "#4E9A47", ink: "#1F5C1A" },
  placed: { label: "Placed", bg: "#E0D4F7", edge: "#7C5BC4", ink: "#4B2F91" },
  not_looking: { label: "Not looking", bg: "#F9CFDF", edge: "#C2456F", ink: "#8A1F47" },
};
/** The colour a card without an availability is drawn from (slate, like a company without a category). */
export const NO_STATUS_EDGE = "#6B7280";

/** The work statuses to choose from as buttons, Unknown (none: "") first, each in its card's colour. */
export const WORK_STATUS_CHOICES: { key: Availability | ""; label: string; color: string }[] = [
  { key: "", label: "Unknown", color: NO_STATUS_EDGE },
  ...(["looking", "passive", "not_looking", "placed"] as const).map((a) => ({ key: a, label: AVAILABILITY[a].label, color: AVAILABILITY[a].edge })),
];

/** A candidate's initials in their status's colours (as their page's banner): pale fill, its edge as a ring, dark letters. */
export function statusLook(availability: Availability | null | undefined): { label: string; bg: string; edge: string; ink: string } {
  return availability ? AVAILABILITY[availability] : { label: "Not set", bg: "#E5E7EB", edge: NO_STATUS_EDGE, ink: "#374151" };
}

/** The work authorization choices on the page (each a colour), from the stored status and pass. */
export type WaKind = "local" | "pr" | "expat" | "needsPass" | "unknown";

export const WA_KIND: Record<WaKind, { label: string; color: string }> = {
  local: { label: "Local", color: "#15803D" },
  pr: { label: "PR", color: "#7E22CE" },
  expat: { label: "Spousal / RP-T", color: "#1D4ED8" },
  needsPass: { label: "Needs pass", color: "#B91C1C" },
  unknown: { label: "Not known", color: "#6B7280" },
};

export function waKind(wa: WorkAuth | null | undefined): WaKind {
  if (!wa) return "unknown";
  if (wa.status === "local") return "local";
  if (wa.status === "requires_visa") return "needsPass";
  return wa.basis === "permanent_resident" ? "pr" : "expat";
}

/** What the column says: the kind, or for an expat the pass they hold. */
export function waColumnLabel(wa: WorkAuth | null | undefined): string {
  const kind = waKind(wa);
  if (kind !== "expat") return WA_KIND[kind].label;
  if (wa?.basis === "rp_t") return "RP-T";
  if (wa?.basis === "spouse_visa") return "Spouse visa";
  return "Expat";
}

/** The work authorization to save for a choice; an expat needs the pass held. Any note is kept. */
export function waFor(kind: WaKind, current: WorkAuth | null | undefined, pass?: "rp_t" | "spouse_visa"): WorkAuth | null {
  const note = current?.note ?? null;
  switch (kind) {
    case "local": return { status: "local", basis: null, note };
    case "pr": return { status: "expat_eligible", basis: "permanent_resident", note };
    case "expat": return { status: "expat_eligible", basis: pass ?? "rp_t", note };
    case "needsPass": return { status: "requires_visa", basis: null, note };
    case "unknown": return null;
  }
}

type Salary = NonNullable<Compensation["currentSalary"]>;
type Range = NonNullable<Compensation["expectedSalary"]>;

/** A figure in whole units ("10,000"), or with both cents when it has any ("12.50", not "12.5"): an hourly rate keeps its cents. */
export function figure(amount: string): string {
  const n = Number(amount);
  const digits = Math.round(n * 100) % 100 === 0 ? 0 : 2;
  return n.toLocaleString("en-MY", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const money = (currency: string, amount: string) => `${currency === "MYR" ? "RM" : currency} ${figure(amount)}`;

export function salaryText(s: Salary): [string, string] {
  return [money(s.currency, s.amount), `/ ${PAY_PERIOD[s.period]}`];
}

/** One figure when there is no maximum or it equals the minimum ("RM 10,000", not "RM 10,000 – 10,000"). */
export function rangeText(r: Range): [string, string] {
  const amount = r.max && Number(r.max) !== Number(r.min) ? `${money(r.currency, r.min)} – ${figure(r.max)}` : money(r.currency, r.min);
  return [amount, `/ ${PAY_PERIOD[r.period]}`];
}

/** The same where there is little room: "RM 7.8k", "RM 7k–8.5k", "USD 90k / year" (a month is not said). */
export function shortRange(r: Range): string {
  const short = (amount: string) => (Number(amount) >= 1000 ? `${String(Math.round(Number(amount) / 100) / 10)}k` : figure(amount));
  const amount = r.max && Number(r.max) !== Number(r.min) ? `${short(r.min)}–${short(r.max)}` : short(r.min);
  return `${r.currency === "MYR" ? "RM" : r.currency} ${amount}${r.period === "month" ? "" : ` / ${PAY_PERIOD[r.period]}`}`;
}

/** "+26% on current", when both figures are in the same currency and period. */
export function raiseText(c: Pick<Compensation, "currentSalary" | "expectedSalary"> | null | undefined): string | null {
  const cur = c?.currentSalary;
  const exp = c?.expectedSalary;
  if (!cur || !exp || cur.currency !== exp.currency || cur.period !== exp.period || Number(cur.amount) <= 0) return null;
  const pct = Math.round(((Number(exp.min) - Number(cur.amount)) / Number(cur.amount)) * 100);
  if (pct === 0) return "About the same as current";
  return `${pct > 0 ? "+" : ""}${String(pct)}% on current`;
}

/**
 * What someone earns and what they want in one line ("RM 6,500 to 7,800"), and under it what that is on top of
 * today's pay, or which of the two was not asked. A month is not said: the list's heading says it.
 */
export function payLine(c: Pick<Compensation, "currentSalary" | "expectedSalary">): { pay: string; note: string } | null {
  const cur = c.currentSalary, exp = c.expectedSalary;
  if (!cur && !exp) return null;
  const per = (p: Salary["period"]) => (p === "month" ? "" : ` / ${PAY_PERIOD[p]}`);
  if (!exp) return cur ? { pay: `${salaryText(cur)[0]}${per(cur.period)}`, note: "Expected pay not asked" } : null;
  const wants = rangeText(exp)[0];
  if (!cur) return { pay: `Wants ${wants}${per(exp.period)}`, note: "Current pay not asked" };
  const alike = cur.currency === exp.currency && cur.period === exp.period;
  const pay = alike ? `${salaryText(cur)[0]} to ${wants.slice(wants.indexOf(" ") + 1)}${per(exp.period)}`
    : `${salaryText(cur)[0]}${per(cur.period)} to ${wants}${per(exp.period)}`;
  return { pay, note: raiseText(c) ?? "" };
}

/** Title and company as one line, whichever are known. */
export function jobLine(c: Candidate): string {
  return [c.currentTitle, c.currentCompany].filter(Boolean).join(" · ");
}

/** Calendar days since a time (here, in local time); null without one. */
function daysSince(iso: string | null | undefined, now: Date): number | null {
  const at = new Date(iso ?? "");
  if (Number.isNaN(at.getTime())) return null;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((day(now) - day(at)) / 86_400_000));
}

/** "Looking out for 6 days", "Placed 3 weeks ago": a status and how long it has been so. */
export function statusFor(availability: Availability | null | undefined, since: string | null | undefined, now: Date = new Date()): string {
  if (!availability) return "Status not set";
  const { label } = AVAILABILITY[availability];
  const days = daysSince(since, now);
  if (days === null) return label;
  if (days === 0) return `${label} since today`;
  const of = (n: number, unit: string) => `${String(n)} ${unit}${n === 1 ? "" : "s"}`;
  const long = days < 14 ? of(days, "day") : days < 60 ? of(Math.floor(days / 7), "week") : days < 730 ? of(Math.floor(days / 30.4), "month") : of(Math.floor(days / 365), "year");
  return availability === "placed" ? `${label} ${long} ago` : `${label} for ${long}`;
}

/** "since 3 Nov 2026 · 5 days": when a status was set and how long ago (whole days). */
export function sinceText(iso: string | null | undefined, now: Date = new Date(), short = false): string | null {
  const days = daysSince(iso, now);
  if (!iso || days === null) return null;
  const at = new Date(iso);
  // short (in lists): the year only when it is not this year
  const date = at.toLocaleDateString("en-GB", short && at.getFullYear() === now.getFullYear()
    ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  return `since ${date} · ${days === 0 ? "today" : days === 1 ? "1 day" : `${String(days)} days`}`;
}
