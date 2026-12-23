// Add company, gone on by hand after a search LinkedIn could not answer: what
// the name looked for changes in the form. A spelling corrected in the search
// is not typed twice, and what the person typed in the form is never lost.
import type { CompanyFormState } from "../companyFormState";
import { companyPage } from "../linkedinCompany";
import { plainName, type LinkedinCompanyFound } from "../LinkedinPageFinder";

/** What HyPlug or LinkedIn put in the form, not typed there: replaced like an empty box while it is as it was put. */
export type Held = Partial<Record<keyof CompanyFormState, string>>;

/** Whether `short` is `long` with words left out, as a search is often shortened ("Bluewater" of "Bluewater Logistics Sdn Bhd"). */
const within = (short: string, long: string) => ` ${plainName(long)} `.includes(` ${plainName(short)} `);

/**
 * name: the name looked for. It goes into an empty Name, or in place of one
 * put there before (the job form's company box, a spelling looked for
 * earlier), but a fuller name stays over its shortened search. picked: the
 * company picked on LinkedIn before. When another was looked for, what its
 * page filled in goes with that page, as when another is picked (another).
 */
export function companyByHand(form: CompanyFormState, held: Held, picked: LinkedinCompanyFound | null, name: string):
{ form: CompanyFormState; held: Held; another: boolean } {
  if (!name) return { form, held, another: false };
  const there = picked && companyPage(picked.url) === companyPage(form.linkedinUrl) ? picked.name : "";
  const another = there !== "" && !within(name, there) && !within(there, name);
  const next = { ...form };
  if (another) {
    for (const [k, put] of Object.entries(held)) if (k !== "name" && put && form[k as keyof Held] === put) Object.assign(next, { [k]: "" });
    next.linkedinUrl = "";
  }
  const free = !form.name.trim() || (form.name === held.name && (there ? another : !within(name, form.name)));
  if (free) next.name = name;
  return { form: next, held: { ...(another ? {} : held), ...(free ? { name } : {}) }, another };
}
