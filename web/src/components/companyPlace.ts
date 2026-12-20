// A company's place from its LinkedIn page (1.236.0). "Based in" on a company's
// page is its city and its country, so the two must come from one place.
// LinkedIn writes a company's headquarters as "Tampa, Florida" or "Shah Alam,
// Selangor": the city is the first part, the country the one the place names
// (a US state is the United States). A city from LinkedIn is never kept with a
// country from elsewhere, such as the country a lead's job ad was found in: a
// company added from a lead showed "Based in Tampa, Malaysia".
import { NAMED_BY_EVERY_PLACE, countryIn } from "./CompanyExtras";

export interface Place { city: string; country: string }

/** The city and the country a headquarters names ("" for what it does not). */
export function placeFrom(headquarters: string | null | undefined): Place {
  const hq = (headquarters ?? "").replace(/\s+/g, " ").trim();
  return { city: (hq.split(",")[0]?.trim() ?? "").slice(0, 100), country: countryIn(hq) };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The city and country a form gets from LinkedIn's headquarters, or null when it names no place (both left as they
 * are). Each may be replaced when empty, or when `before` holds it: what an earlier read, or a guess (the country of a
 * lead's job location), put there; with `update` (Update from LinkedIn, a company in HyPlug) whenever LinkedIn names
 * it. A guessed country goes when LinkedIn's city comes in, even for a country LinkedIn's words do not name; a city
 * typed in keeps its guessed country. LinkedIn's city never goes in beside a kept country that is elsewhere: one its
 * words name another for, or name none for though they would ("Lyon" beside Malaysia); then a city an earlier read put
 * there goes too.
 */
export function placeFill(now: Place, before: Partial<Place>, headquarters: string | null | undefined, update = false): Place | null {
  const place = placeFrom(headquarters);
  if (!place.city && !place.country) return null;
  const cityFree = (update && !!place.city) || !now.city.trim() || now.city === before.city;
  const cityTyped = !cityFree && !same(now.city, place.city); // a city of their own: its country stays with it
  const countryFree = (update && !!place.country) || !now.country.trim() || (!cityTyped && now.country === before.country);
  const country = countryFree && (place.country || cityFree) ? place.country : now.country;
  // A country kept that LinkedIn's words name, or cannot name (Tokyo, Tokyo; JP), takes the city; one elsewhere does not.
  const kept = country.trim().toUpperCase();
  const elsewhere = !!kept && (place.country ? !same(kept, place.country) : NAMED_BY_EVERY_PLACE.includes(kept));
  const earlier = !update && !!now.city.trim() && now.city === before.city; // put there by an earlier read
  const city = cityFree && !elsewhere ? place.city : earlier ? "" : now.city;
  return { city, country };
}
