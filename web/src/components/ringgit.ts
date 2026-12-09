// About how much a salary in another currency is in ringgit, with
// Bank Negara Malaysia's daily rates (GET /v1/exchange-rates). The browser
// converts: no salary is sent to the server for it. Nothing for ringgit, a
// currency with no rate, or a figure that is not a number: no guess.
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay } from "../labels";

export type ExchangeRate = Schemas["ExchangeRate"];
/** The rates by currency code. */
export type Rates = ReadonlyMap<string, ExchangeRate>;

const NONE: Rates = new Map();

/** A figure as typed ("316,667", "9667.00") as a number; null when it is not one, or not above 0. */
function amountOf(value: string | null | undefined): number | null {
  const plain = (value ?? "").replace(/[,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(plain)) return null;
  const n = Number(plain);
  return n > 0 ? n : null;
}

/** The rate for a currency other than ringgit, if Bank Negara quotes it. */
export function rateFor(currency: string, rates: Rates): ExchangeRate | null {
  const code = currency.trim().toUpperCase();
  if (!code || code === "MYR") return null;
  return rates.get(code) ?? null;
}

/** An amount in ringgit, rounded to the ringgit; null when there is no rate or no figure. */
export function toRinggit(amount: string | null | undefined, currency: string, rates: Rates): number | null {
  const rate = rateFor(currency, rates);
  const n = amountOf(amount);
  const perUnit = rate ? Number(rate.rate) / rate.unit : NaN;
  if (n === null || !(perUnit > 0)) return null;
  return Math.round(n * perUnit);
}

const ringgit = (n: number) => n.toLocaleString("en-MY", { maximumFractionDigits: 0 });

/** "≈ RM 15,840", or for a range "≈ RM 12,000 – 14,500" (one figure when both round the same); null when nothing can be shown. */
export function ringgitText(min: string | null | undefined, max: string | null | undefined, currency: string, rates: Rates): string | null {
  const from = toRinggit(min, currency, rates);
  if (from === null) return null;
  const to = toRinggit(max, currency, rates);
  return to !== null && to !== from ? `≈ RM ${ringgit(from)} – ${ringgit(to)}` : `≈ RM ${ringgit(from)}`;
}

/** "BNM rate 9 Dec 2026: 100 INR = RM 5.03" (per 1 where Bank Negara quotes so: "1 SGD = RM 3.3"). */
export function rateTitle(rate: ExchangeRate): string {
  return `BNM rate ${formatDay(rate.date)}: ${String(rate.unit)} ${rate.currency} = RM ${rate.rate}`;
}

/** How old a rate may be, in days, before its day is shown beside the figure. */
const OLD_AFTER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The rate's day ("2 Dec", with the year when not this year) when it is more than a week old; null while it is recent. */
export function oldRateDay(rate: ExchangeRate, now: Date = new Date()): string | null {
  const day = new Date(`${rate.date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || now.getTime() - day.getTime() <= OLD_AFTER_DAYS * DAY_MS) return null;
  const sameYear = day.getUTCFullYear() === now.getUTCFullYear();
  return day.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

/** Bank Negara's rates, fetched only while a figure needs them (in a currency other than ringgit). */
export function useExchangeRates(needed: boolean): Rates {
  const rates = useQuery({
    queryKey: ["exchange-rates"],
    queryFn: async () => unwrap(await api.GET("/v1/exchange-rates")),
    enabled: needed,
    staleTime: 60 * 60 * 1000, // fetched once a day by the server
    retry: false, // a role that may not see salaries is refused: nothing is shown
  });
  const items = (rates.data as Partial<Schemas["ExchangeRateList"]> | undefined)?.items;
  if (!Array.isArray(items)) return NONE;
  return new Map(items.map((r) => [r.currency, r]));
}

/** Whether any of these currencies is one a rate is wanted for (not ringgit, not blank). */
export function wantsRates(...currencies: (string | null | undefined)[]): boolean {
  return currencies.some((c) => !!c && c.trim() !== "" && c.trim().toUpperCase() !== "MYR");
}
