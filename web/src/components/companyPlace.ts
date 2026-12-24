// A company's place from its LinkedIn page (1.240.0). "Based in" on a company's
// page is its city and its country, so the two must come from one place.
// LinkedIn writes a company's headquarters as "Tampa, Florida" or "Shah Alam,
// Selangor": the city is the first part, the country the one the place names
// (a US state is the United States). A city from LinkedIn is never kept with a
// country from elsewhere, such as the country a lead's job ad was found in: a
// company added from a lead showed "Based in Tampa, Malaysia".
import { NAMED_BY_EVERY_PLACE, NAMED_BY_PLACES, countryIn } from "./CompanyExtras";

export interface Place { city: string; country: string }

/** The city and the country a headquarters names ("" for what it does not). */
export function placeFrom(headquarters: string | null | undefined): Place {
  const hq = (headquarters ?? "").replace(/\s+/g, " ").trim();
  return { city: (hq.split(",")[0]?.trim() ?? "").slice(0, 100), country: countryIn(hq) };
}

// The US postal codes of its states, as a US place is often written ("Austin, TX").
const US_CODES = new Set(("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA " +
  "RI SC SD TN TX UT VT VA WA WV WI WY PR").split(" "));
/** Written as a US place is: a closing state code ("Austin, TX"), Georgia, or Washington DC (also "D.C."). */
function writtenUS(headquarters: string | null | undefined): boolean {
  const hq = (headquarters ?? "").trim();
  const code = /,\s*([A-Z]{2})$/.exec(hq)?.[1];
  return (!!code && US_CODES.has(code)) || /\bgeorgia$/i.test(hq) || /\bd\.?\s?c\.?$/i.test(hq);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What a headquarters names, beside the country kept. A place written the US way ("Austin, TX", "Atlanta, Georgia",
 * "Washington, DC") is the United States only beside a US kept, typed or guessed: elsewhere the same letters are
 * another country's ("Perth, WA", "Bogotá, D.C.", "Milano, MI").
 */
function placeBeside(kept: string, headquarters: string | null | undefined): Place {
  const read = placeFrom(headquarters);
  return kept.trim().toUpperCase() === "US" && writtenUS(headquarters) ? { ...read, country: "US" } : read;
}

/**
 * The city and country a form gets from LinkedIn's headquarters, or null when it names no place (both left as they
 * are). Each may be replaced when empty, or when `before` holds it: what an earlier read, or a guess (the country of a
 * lead's job location), put there; with `update` (Update from LinkedIn, a company in HyPlug) whenever LinkedIn names
 * it. A guessed country stays only beside a place that fits it: one LinkedIn's words name it for, or name no country
 * for when it is one whose places they would name ("Osaka, Osaka" beside Japan, not "Paris" beside Indonesia); a city
 * typed in keeps its guessed country. LinkedIn's city never goes in beside a kept country that is elsewhere: one its
 * words name another for, or name none for though they would ("Lyon" beside Malaysia); then a city an earlier read put
 * there goes too.
 */
export function placeFill(now: Place, before: Partial<Place>, headquarters: string | null | undefined, update = false): Place | null {
  const place = placeBeside(now.country, headquarters);
  if (!place.city && !place.country) return null;
  const cityFree = (update && !!place.city) || !now.city.trim() || now.city === before.city;
  const cityTyped = !cityFree && !same(now.city, place.city); // a city of their own: its country stays with it
  const countryFree = (update && !!place.country) || !now.country.trim() || (!cityTyped && now.country === before.country);
  // LinkedIn's words naming no country, a country guessed (or read) stays unless its places are ones they would name.
  const gone = cityFree && NAMED_BY_PLACES.includes(now.country.trim().toUpperCase());
  const country = !countryFree ? now.country : place.country ? place.country : gone ? "" : now.country;
  // A country kept that LinkedIn's words name, or cannot name (Tokyo, Tokyo; JP), takes the city; one elsewhere does not.
  const kept = country.trim().toUpperCase();
  const elsewhere = !!kept && (place.country ? !same(kept, place.country) : NAMED_BY_EVERY_PLACE.includes(kept));
  const earlier = !update && !!now.city.trim() && now.city === before.city; // put there by an earlier read
  const city = cityFree && !elsewhere ? place.city : earlier ? "" : now.city;
  return { city, country };
}

/**
 * For a company in HyPlug whose page is picked (linkedin/companyPick.ts): the city and country to fill in (fill), only
 * where they are empty and from one place, and what LinkedIn says (says). A city standing there that is not LinkedIn's
 * gets no country from it either: never "Klang, Singapore".
 */
export function placeIfEmpty(now: Place, headquarters: string | null | undefined): { fill: Place; says: Place } {
  const says = placeBeside(now.country, headquarters);
  const elsewhere = !!now.city.trim() && !same(now.city, says.city);
  return { fill: (elsewhere ? null : placeFill(now, {}, headquarters)) ?? now, says };
}

/**
 * What of a filled place the page holds, to be replaced by the next page's read like an empty field: what it put
 * there, and what it left that was empty or held already (a guess kept); not what the person typed.
 */
export function placeHeld(now: Place, before: Partial<Place>, filled: Place): Partial<Place> {
  const held: Partial<Place> = {};
  for (const f of ["city", "country"] as const) {
    if (filled[f] !== now[f] || !now[f].trim() || now[f] === before[f]) held[f] = filled[f];
  }
  return held;
}
