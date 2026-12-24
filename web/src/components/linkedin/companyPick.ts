// A company already in HyPlug, its LinkedIn page picked from what LinkedIn
// found (Edit company): what that page says fills only the boxes still empty,
// and what stands there is never replaced (Update from LinkedIn does that, on
// a click). Another one picked, or the page taken out again, takes along what
// the first one filled in.
import { keysOf } from "../../labels";
import type { CompanyFormState } from "../companyFormState";
import { placeFill, placeIfEmpty } from "../companyPlace";
import { type LinkedinAbout, sizeFromLinkedin } from "../linkedinCompany";

/** The boxes a company's LinkedIn page says something about, by the words the line under it uses. */
const BOXES = { size: "size", website: "website", about: "about", city: "city", country: "country" } as const;
type Box = keyof typeof BOXES;

/** What LinkedIn put in a box, and what stood there before it. */
export type Laid = Partial<Record<Box, { now: string; was: string }>>;

/** laid, with what a read of LinkedIn changed from `then` to `now`. */
export function laidBy(laid: Laid, then: CompanyFormState, now: CompanyFormState): Laid {
  const next = { ...laid };
  for (const k of keysOf(BOXES)) {
    if (now[k] !== then[k]) next[k] = { now: now[k], was: laid[k]?.now === then[k] ? laid[k].was : then[k] };
  }
  return next;
}

/** The form without what LinkedIn put there: what stood in each box comes back, what was typed since stays (a city with its country). */
export function takeOut(form: CompanyFormState, laid: Laid): CompanyFormState {
  const next = { ...form };
  const ownCity = !!laid.city && form.city.trim() !== "" && form.city !== laid.city.now;
  for (const k of keysOf(BOXES)) {
    const put = laid[k];
    if (put && form[k] === put.now && !(k === "country" && ownCity)) Object.assign(next, { [k]: put.was });
  }
  return next;
}

/** One text, or one address: "northwind.example.com" is "https://www.northwind.example.com/". */
const plain = (k: Box, s: string) => {
  const t = s.replace(/\s+/g, " ").trim().toLowerCase();
  return k === "website" ? t.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "") : t;
};

/** The form with its empty boxes filled in from LinkedIn (filled), and the boxes that say something else than LinkedIn does and Update from LinkedIn would replace (left). */
export function fillEmpty(form: CompanyFormState, a: LinkedinAbout): { form: CompanyFormState; filled: string[]; left: string[] } {
  const at = { city: form.city, country: form.country };
  const { fill, says } = placeIfEmpty(at, a.headquarters);
  const updated = placeFill(at, {}, a.headquarters, true) ?? at;
  const read = { size: sizeFromLinkedin(a.size) ?? "", website: a.website, about: a.about, ...says };
  const next = { ...form, ...fill };
  const filled: string[] = [], left: string[] = [];
  for (const k of keysOf(BOXES)) {
    if (k !== "city" && k !== "country" && !form[k].trim()) Object.assign(next, { [k]: read[k] });
    if (next[k] !== form[k]) filled.push(BOXES[k]);
    else if ((k === "city" || k === "country") && updated[k] === form[k]) continue; // an update keeps it too
    else if (form[k].trim() && read[k].trim() && plain(k, read[k]) !== plain(k, form[k])) left.push(BOXES[k]);
  }
  return { form: next, filled, left };
}

/** "size", "size and city", "size, website and city". */
const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`);

/** What the line under the page says once it is read. */
export function pickedWords(filled: string[], left: string[]): string {
  const one = left.length === 1;
  return [
    filled.length ? `Filled in from LinkedIn: ${listed(filled)}.` : "Its LinkedIn page is in; nothing else was filled in.",
    "Save to keep it.",
    left.length ? `LinkedIn says something else for ${listed(left)}: left as ${one ? "it is" : "they are"}. “Update from LinkedIn” replaces ${one ? "it" : "them"}.` : "",
  ].filter(Boolean).join(" ");
}
