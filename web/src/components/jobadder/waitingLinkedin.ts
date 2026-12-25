// A waiting company's LinkedIn page (1.271.0): what the page says fills only
// the fields JobAdder left empty (never one emptied here on purpose, nor the
// name), as Edit company does for a page picked. Its industry is LinkedIn's
// own words: Make live finds yours for it.
import { placeIfEmpty } from "../companyPlace";
import { type LinkedinAbout, sizeFromLinkedin } from "../linkedinCompany";
import { type LinkedinCompanyFound, plainName } from "../LinkedinPageFinder";
import { type Box, FIELD_LABEL, type FieldIn, type FieldName, type Form } from "./waitingForm";

/** What was filled in from a page, for when another is chosen. */
export type Laid = Partial<Record<FieldName, string>>;

const typed = (text: string): Box => ({ text, pick: null, back: false });
const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The form without what a page before this one filled in (what was typed over it since stays). */
export function withoutLaid(form: Form, laid: Laid): Form {
  const next = { ...form };
  for (const [field, text] of Object.entries(laid) as [FieldName, string][]) {
    if (next[field]?.text === text) next[field] = typed("");
  }
  return next;
}

/** The form with its empty fields filled in from the company's page, and what was. */
export function fillFrom(fields: FieldIn[], form: Form, a: LinkedinAbout): { form: Form; laid: Laid } {
  const text = (field: FieldName) => form[field]?.text.trim() ?? "";
  const emptied = (f: FieldIn) => f.changed && f.value === null; // by someone, here
  const place = placeIfEmpty({ city: text("city"), country: text("country") }, a.headquarters).fill;
  const says: Laid = {
    website: a.website.trim(), industry: oneLine(a.industry, 100), size: sizeFromLinkedin(a.size) ?? "", city: place.city, country: place.country, about: a.about.trim().slice(0, 4000),
  };
  const next = { ...form }, laid: Laid = {};
  for (const f of fields) {
    const said = says[f.field];
    if (!said || text(f.field) || emptied(f)) continue;
    next[f.field] = typed(said);
    laid[f.field] = said;
  }
  return { form: next, laid };
}

/** The fields filled in, in words: "industry, size and website". */
export const laidWords = (laid: Laid, first: string[] = []) => new Intl.ListFormat("en-GB", { type: "conjunction" })
  .format([...first, ...(Object.keys(laid) as FieldName[]).map((f) => FIELD_LABEL[f].toLowerCase())]);

/** What a company is looked for by: its name without what LinkedIn seldom has, its legal form at the end and brackets ("Northwind (M) Sdn. Bhd." is "Northwind"). */
export function searchName(name: string): string {
  const plain = name.replace(/\((?:M|S|SG|MY|HK)\)/gi, " ").replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
  const LEGAL = /[\s,]+(?:sdn\.?\s*bhd|berhad|bhd|pte\.?\s*ltd|pvt\.?\s*ltd|private\s+limited|co\.?,?\s*ltd|ltd|limited|inc|llc|llp|plc|corp|tbk|gmbh)\.?$/i;
  return (plain.replace(LEGAL, "").trim() || name.trim()).slice(0, 200);
}

/** The one company found of the very same name (its legal form, and an "(M)", aside); undefined when none is, or several are. */
export function sameNamed(name: string, found: LinkedinCompanyFound[]): LinkedinCompanyFound | undefined {
  const names = [plainName(name), plainName(searchName(name))].filter(Boolean);
  const same = found.filter((c) => names.includes(plainName(c.name)));
  return same.length === 1 ? same[0] : undefined;
}
