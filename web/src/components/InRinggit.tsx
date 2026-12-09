// "≈ RM 15,840" beside a salary in another currency: small and muted. Which
// day's Bank Negara rate it used is read out to screen readers and shown on
// hover, and shown beside it ("(rate of 2 Dec)") once that rate is more than
// a week old. Nothing for ringgit or a currency with no rate.
import { formatDay } from "../labels";
import { oldRateDay, rateFor, rateTitle, ringgitText, type Rates } from "./ringgit";

export function InRinggit({ min, max, currency, rates, className }: {
  /** The figure (or a range's lowest), as typed or stored. */
  min: string | null | undefined;
  /** A range's highest, if any. */
  max?: string | null;
  currency: string;
  rates: Rates;
  className?: string;
}) {
  const text = ringgitText(min, max, currency, rates);
  const rate = rateFor(currency, rates);
  if (!text || !rate) return null;
  const old = oldRateDay(rate);
  return (
    <span className={className ? `in-ringgit ${className}` : "in-ringgit"} title={rateTitle(rate)}>
      {text}
      {old && <span className="rate-day" aria-hidden="true"> (rate of {old})</span>}
      <span className="visually-hidden"> at Bank Negara Malaysia&apos;s rate of {formatDay(rate.date)}</span>
    </span>
  );
}
