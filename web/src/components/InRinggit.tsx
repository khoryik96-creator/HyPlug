// "≈ RM 15,840" beside a salary in another currency: small and
// muted, with Bank Negara's rate and its date on hover. Nothing for ringgit
// or a currency with no rate.
import { rateFor, rateTitle, ringgitText, type Rates } from "./ringgit";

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
  return <span className={className ? `in-ringgit ${className}` : "in-ringgit"} title={rateTitle(rate)}>{text}</span>;
}
