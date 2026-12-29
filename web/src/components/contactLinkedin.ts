// A new contact from their LinkedIn profile: what the companion read (name,
// current roles), the companies in HyPlug that may be theirs, and what
// happens once the contact is saved (an email guessed from colleagues', then
// verified; their time at the company checked on LinkedIn, which records
// since when, or marks them as having left).
import { api, type Contact, type Schemas, unwrap } from "../api/client";
import { companionCall } from "../companion";
import { companyNumber, newStarting } from "./companyNumber";
import { withoutCountry } from "./CountryTag";
import { companyPage } from "./linkedinCompany";

export interface Role { company_url: string; company_name: string; title: string; since: string }
/** roles_unread: a role they hold now is on LinkedIn, and the companion could not read it for sure (1.27.0). */
export interface ProfileRead { url: string; name: string; roles: Role[]; roles_unread?: boolean }

/** Their LinkedIn profile as the companion opens it, or "" if it is not one. */
export function profilePage(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const m = /^\/in\/([A-Za-z0-9_%~-]+)\/?/.exec(u.pathname);
    return /(^|\.)linkedin\.com$/i.test(u.hostname) && m ? `https://www.linkedin.com/in/${m[1] ?? ""}` : "";
  } catch {
    return "";
  }
}

/** The current role at the company chosen (its LinkedIn page), else their first current role. */
export function roleAt(roles: Role[], companyLinkedin: string | null | undefined): Role | undefined {
  const page = companyPage(companyLinkedin ?? "");
  return roles.find((r) => page && r.company_url === page) ?? roles[0];
}

export interface CompanyMatch { id: string; name: string; detail: string | null; samePage: boolean }

/** Companies in HyPlug that may be where they work: the same LinkedIn page first, then similar names. */
export function companiesFor(role: Role): Promise<CompanyMatch[]> {
  return companiesNamed(role.company_name, role.company_url);
}

const SUFFIX = /\b(sdn\.?|bhd\.?|berhad|plc|inc\.?|ltd\.?|limited|llc|pte\.?|corp\.?)\b|\(m\)/gi;
/** A company's name without legal suffixes, case or punctuation ("Maju Bank (M) Berhad" -> "maju bank"). */
export const plainName = (name: string) => name.toLowerCase().replace(SUFFIX, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Companies in HyPlug that may be the one named (or with this LinkedIn
 * page): the same page first, then the same name (suffixes aside), then
 * similar names.
 */
export async function companiesNamed(name: string, page = ""): Promise<CompanyMatch[]> {
  // The first words of the name find "Maju Bank Berhad" from "Maju Bank".
  const q = name.replace(SUFFIX, " ").replace(/[^\p{L}\p{N}&' -]+/gu, " ").trim().split(/\s+/).slice(0, 2).join(" ");
  // More than are offered: the one with exactly this name is offered even when many share its first words.
  const items = q ? unwrap(await api.GET("/v1/companies", { params: { query: { q, limit: 25 } } })).items : [];
  const plain = plainName(name);
  const rank = (c: { name: string; linkedinUrl: string | null }) =>
    (page && companyPage(c.linkedinUrl ?? "") === page ? 2 : 0) + (plainName(c.name) === plain ? 1 : 0);
  return [...items]
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 8)
    .map((c) => ({ id: c.id, name: c.name, detail: c.city, samePage: !!page && companyPage(c.linkedinUrl ?? "") === page }));
}

/** A company's name to search LinkedIn by: without its legal suffixes, the dots and commas they leave, and HyPlug's "[MY]" after it. */
export const shortName = (company: string) =>
  withoutCountry(company).replace(SUFFIX, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}&]/u.test(w)).join(" ");

/**
 * LinkedIn's people search for a contact: the name (or whatever was typed in
 * the search box), then the company unless already typed (its legal suffixes
 * left out: "Sdn Bhd" finds no one), or "" before anything is typed.
 */
export function peopleSearch(name: string, company = ""): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const firm = shortName(company).split(" ").filter(Boolean);
  const typed = ` ${words.join(" ").toLowerCase()} `;
  const keywords = [...words, ...(firm.length && !typed.includes(` ${firm.join(" ").toLowerCase()} `) ? firm : [])].join(" ");
  return `https://www.linkedin.com/search/results/people/?${new URLSearchParams({ keywords }).toString()}`;
}

/** The same search from a contact's first and last name. */
export const peopleSearchUrl = (firstName: string, lastName: string, company = "") => peopleSearch(`${firstName} ${lastName}`, company);

// Letters people write after their name, known ones only: a family name in capitals ("Mei Ling LIM") is no such thing.
const LETTERS_AFTER = new Set(("acca fcca cpa fcpa cfa cima acma fcma cgma mba emba dba phd msc bsc llb llm pmp prince2 cissp cisa cism itil csm"
  + " chrp chrm mihrm cipd mcipd fcipd shrm shrm-cp shrm-scp phr sphr gphr ihrp-cp ihrp-sp").split(" "));

const noName = (w: string) => !/\p{L}/u.test(w) || LETTERS_AFTER.has(w.toLowerCase().replace(/[().]/g, ""));

/** The words of a name as LinkedIn shows it, without what is no part of it: ", ACCA", "| Hiring", "(She/Her)", "MBA", an emoji. "Dato'" and "Dr" stay. */
function nameWords(full: string): string[] {
  const wordsOf = (s = "") => s.split(/\s+/).filter(Boolean);
  const said = full.replace(/\((?:she|he|they|her|him)\b[^)]*\)/gi, " ").replace(/^[^\p{L}(]+/u, "");
  const before = wordsOf(said.split(/[,|]|\s[-–—•·]\s/)[0]);
  const words = before.length > 1 ? before : wordsOf(said).map((w) => w.replace(/,+$/, "")); // "Lim, Dana" is all of it
  while (words.length > 1 && noName(words.at(-1) ?? "")) words.pop();
  return words;
}

/** "Farah binti Aziz, ACCA" -> first "Farah binti", last "Aziz". */
export function nameParts(full: string): { firstName: string; lastName: string } {
  const words = nameWords(full);
  return words.length < 2 ? { firstName: words[0] ?? "", lastName: "" } : { firstName: words.slice(0, -1).join(" "), lastName: words.at(-1) ?? "" };
}

/** The boxes of a contact's form a profile fills in. */
export interface ProfileBoxes { firstName: string; lastName: string; title: string }

/** The rest of a name beside a part of it at its start or end ("Dana Lim Mei Ling" beside "Dana": "Lim Mei Ling"); null when it is not there. */
function restOfName(full: string, part: string): string | null {
  const words = full.split(" "), asked = part.toLowerCase().trim().split(/\s+/);
  const same = (some: string[]) => some.join(" ").toLowerCase() === asked.join(" ");
  return same(words.slice(0, asked.length)) ? words.slice(asked.length).join(" ")
    : same(words.slice(-asked.length)) ? words.slice(0, -asked.length).join(" ") : null;
}

/**
 * The boxes once a profile is taken in. What was typed stays; what another profile put there (was) goes. With one
 * name box typed in, the other gets the rest of the name, never a part of it twice.
 */
export function filledIn(now: ProfileBoxes, was: ProfileBoxes, profile: ProfileBoxes): ProfileBoxes {
  const typed = (k: keyof ProfileBoxes) => (now[k] === was[k] ? "" : now[k].trim());
  const first = typed("firstName"), last = typed("lastName");
  const full = `${profile.firstName} ${profile.lastName}`.trim();
  const beside = (part: string) => (part ? restOfName(full, part) : null);
  return {
    firstName: first ? now.firstName : beside(last) ?? profile.firstName,
    lastName: last ? now.lastName : beside(first) ?? profile.lastName,
    title: typed("title") ? now.title : profile.title,
  };
}

/**
 * Once a new contact is saved: with no email, one guessed from colleagues'
 * (saving it verifies it); with a LinkedIn profile at a company with a
 * LinkedIn page, and the companion in this browser, their time there checked
 * (since when, or left).
 */
export async function afterContactAdded(contact: Contact, withCompanion: boolean): Promise<void> {
  if (!contact.email) {
    const guess = unwrap(await api.GET("/v1/contacts/{contactId}/email-suggestion", { params: { path: { contactId: contact.id } } })).suggestion;
    if (guess) await api.PATCH("/v1/contacts/{contactId}", { params: { path: { contactId: contact.id } }, body: { version: contact.version, email: guess.email } });
  }
  if (!contact.linkedinUrl || !withCompanion) return; // the check needs the companion in this browser
  const started = unwrap(await api.POST("/v1/contacts/linkedin-checks", { body: { contactId: contact.id } }));
  const check = started.checks[0];
  if (!check) return; // the company has no LinkedIn page
  let body: Schemas["ContactLinkedinCheckAnswer"];
  try {
    const company = await companyNumber({ companyId: started.companyId, linkedinUrl: started.companyUrl, run: newStarting(), withName: true });
    if (!company) return; // never stopped: nobody is shown a Stop here
    const read = await companionCall<{ url: string; company_url: string; company_id: string; joined: string; left: string; current: boolean | null; matched_by_name?: boolean }>("employment",
      { operation_id: check.id, url: check.profileUrl, company_url: started.companyUrl, company_id: company.id,
        company_names: [started.companyName, company.name].filter(Boolean) });
    body = { profileUrl: read.url, companyUrl: read.company_url, linkedinCompanyId: read.company_id, joined: read.joined, left: read.left, current: read.current,
      ...(read.matched_by_name ? { matchedByName: true } : {}) };
  } catch (e) {
    body = { error: e instanceof Error ? e.message.slice(0, 300) : "Could not be read." };
  }
  await api.POST("/v1/contacts/linkedin-checks/{checkId}/answer", { params: { path: { checkId: check.id } }, body });
}
