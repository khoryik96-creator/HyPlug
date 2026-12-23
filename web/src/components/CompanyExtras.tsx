// The company fields an agency made mandatory (Settings › Fields), on quick
// "add a company" forms that otherwise ask only for its name and LinkedIn
// page: Find HR's company step for a lead, and following a contact who moved
// (1.164.0). Without them the server refuses the company ("Country: is
// mandatory in your company's settings") and the form could not be sent.
import type { Schemas } from "../api/client";
import { COMPANY_SIZE, keysOf } from "../labels";
import { ALL_COUNTRIES } from "./countries";
import { countryNamed } from "./countryNames";
import { CountryList, useFavourites } from "./favourites";
import { type IndustryChoices, IndustryPicker } from "./IndustryPicker";
import { useFieldSettings } from "./useFieldSettings";

export type CompanyExtraValues = { text: Record<string, string>; industry?: IndustryChoices; industryLabel?: string };
type Body = Partial<Schemas["CompanyCreate"]>;

const TEXT: Record<string, { label: string; code?: boolean; area?: boolean }> = {
  website: { label: "Website" }, phone: { label: "Phone" }, city: { label: "City" },
  country: { label: "Country (2-letter code)", code: true }, registrationNumber: { label: "Registration no. (e.g. SSM)" },
  address: { label: "Address", area: true }, about: { label: "About", area: true },
};
/** The fields these forms may need beyond the name and the LinkedIn page they always ask for. */
const EXTRA = ["country", "city", "industry", "size", "website", "phone", "registrationNumber", "address", "about"] as const;

/** The mandatory fields still to ask for (none while the settings load: the server then names any missing). */
export function useCompanyExtras(): string[] {
  const fs = useFieldSettings();
  return EXTRA.filter((f) => fs.mandatory("company", f));
}

/** Whether every needed field has a value (the create waits until it has: the server would refuse it). */
export function companyExtrasFilled(values: CompanyExtraValues, needed: string[]): boolean {
  return needed.every((f) => (f === "industry" ? (values.industry?.ids.length ?? 0) > 0 : (values.text[f] ?? "").trim() !== ""));
}

// The US states by name, as LinkedIn writes a US company's headquarters ("Tampa, Florida"; 1.240.0). Georgia is
// left out: it is a country too.
const US_STATES = new RegExp(`\\b(?:${["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota",
  "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina",
  "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah",
  "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia"].join("|")})$`, "i");

// Malaysia by name, by every state and federal territory as each is spelt, and by the places only it has (1.240.0).
const MY_NAMED = new RegExp(`\\b(?:${["malaysia", "kuala lumpur", "selangor", "penang", "pinang", "pulau pinang", "johor", "perak", "sabah",
  "sarawak", "kedah", "kelantan", "terengganu", "pahang", "negeri sembilan", "negri sembilan", "melaka", "malacca", "perlis", "labuan",
  "putrajaya", "wilayah persekutuan", "petaling jaya", "shah alam", "cyberjaya"].join("|")})\\b`, "i");
// Its main cities, as a headquarters may be written alone ("Kota Kinabalu"): only alone, since some are elsewhere too
// ("Georgetown, Texas", "George Town, Cayman Islands", "Taiping, Taichung"); with their state, MY_NAMED has them.
const MY_CITY_ALONE = new RegExp(`^(?:${["subang jaya", "klang", "port klang", "puchong", "kajang", "bangi", "seri kembangan", "ampang", "cheras",
  "damansara", "bangsar", "mont kiara", "rawang", "sepang", "nilai", "seremban", "george town", "georgetown", "butterworth", "bayan lepas",
  "ipoh", "taiping", "johor bahru", "iskandar puteri", "batu pahat", "muar", "kulai", "alor setar", "sungai petani", "kulim", "kota bharu",
  "kuala terengganu", "kuantan", "kota kinabalu", "sandakan", "tawau", "kuching", "miri", "sibu", "bintulu"].join("|")})$`, "i");

/** The countries whose every place countryIn names (by its states, 1.240.0): a place it does not name is elsewhere. */
export const NAMED_BY_EVERY_PLACE = ["MY", "SG", "US"];
/** The countries countryIn names by some of their places: a guess of one of them goes with a place it does not name. */
export const NAMED_BY_PLACES = ["MY", "SG", "ID", "PH", "TH", "VN", "HK", "IN", "AU", "GB", "US", "AE"];

/** A country a place names ("Petaling Jaya, Malaysia", "Jeddah, Saudi Arabia", "…, MY", "Tampa, Florida"), else "". A
 *  closing country counts first, any of them by its usual names (Georgia is a US state too: not said), then a place's
 *  own name, another country's or a US state's before Malaysia's places ("Georgetown, Texas"); a closing code only when
 *  it is a country's ("Austin, TX" is not). */
export function countryIn(place: string | null | undefined): string {
  const p = (place ?? "").trim();
  const last = countryNamed(p.slice(p.lastIndexOf(",") + 1));
  if (last && last !== "GE") return last;
  const known: [RegExp, string][] = [
    [/\bsingapore\b/i, "SG"], [/\bindonesia\b|jakarta/i, "ID"], [/\bphilippines\b|manila/i, "PH"], [/\bthailand\b|bangkok/i, "TH"],
    [/\bvietnam\b|ho chi minh|hanoi/i, "VN"], [/\bhong kong\b/i, "HK"], [/\bindia\b/i, "IN"], [/\baustralia\b/i, "AU"],
    [/\bunited kingdom\b|\bengland\b|\blondon\b/i, "GB"], [/\bunited states\b|\busa\b/i, "US"], [/\bunited arab emirates\b|\bdubai\b/i, "AE"], [US_STATES, "US"],
    [MY_NAMED, "MY"], [MY_CITY_ALONE, "MY"]];
  const named = known.find(([re]) => re.test(p))?.[1];
  if (named) return named;
  const code = /,\s*([A-Z]{2})$/.exec(p)?.[1];
  return code && ALL_COUNTRIES.includes(code) ? code : "";
}

/** Inputs for the mandatory fields, labelled and required. */
export function CompanyExtras({ needed, values, onChange, disabled = false, idPrefix }: {
  needed: string[]; values: CompanyExtraValues; onChange: (v: CompanyExtraValues) => void; disabled?: boolean; idPrefix: string;
}) {
  const favs = useFavourites();
  const set = (f: string, v: string) => { onChange({ ...values, text: { ...values.text, [f]: v } }); };
  return (
    <>
      {needed.map((f) => {
        if (f === "industry") {
          return <IndustryPicker key={f} required value={values.industry} legacy={values.industryLabel ?? ""}
            onChange={(industry, industryLabel) => { onChange({ ...values, industry, industryLabel }); }} />;
        }
        if (f === "size") {
          return (
            <label key={f} className="field">Size
              <select required value={values.text.size ?? ""} disabled={disabled} onChange={(e) => { set(f, e.target.value); }}>
                <option value="">Choose…</option>
                {keysOf(COMPANY_SIZE).map((k) => <option key={k} value={k}>{COMPANY_SIZE[k]}</option>)}
              </select>
            </label>
          );
        }
        const t = TEXT[f] ?? { label: f };
        return (
          <span key={f} className="company-extra">
            <label className="field">{t.label}
              {t.area
                ? <textarea required rows={2} value={values.text[f] ?? ""} disabled={disabled} onChange={(e) => { set(f, e.target.value); }} />
                : <input required value={values.text[f] ?? ""} disabled={disabled} maxLength={t.code ? 2 : 300}
                  className={t.code ? "code" : undefined} list={t.code ? `${idPrefix}-countries` : undefined}
                  onChange={(e) => { set(f, t.code ? e.target.value.toUpperCase() : e.target.value); }} />}
            </label>
            {t.code && <CountryList id={`${idPrefix}-countries`} fav={favs.of("country")} />}
          </span>
        );
      })}
    </>
  );
}

/** The extras asked for as request fields (empty ones left out, so the API names what is missing). */
export function companyExtrasBody(values: CompanyExtraValues, needed: string[]): Body {
  const out: Record<string, unknown> = {};
  for (const [f, raw] of Object.entries(values.text)) {
    const v = raw.trim();
    if (!needed.includes(f)) continue; // only what was shown
    if (v) out[f] = f === "country" ? v.toUpperCase() : v;
  }
  if (needed.includes("industry") && values.industry && values.industry.ids.length > 0) {
    out.industrySelections = values.industry;
    if (values.industryLabel) out.industry = values.industryLabel;
  }
  return out;
}
