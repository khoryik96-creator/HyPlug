// What a parsed CV suggests for a candidate's profile, field by field, and the
// update that applies the suggestions a recruiter ticked. Nothing a person
// entered is replaced unless they tick it.
import type { Candidate, Schemas } from "../api/client";
import { splitName } from "../import/mapping";
import { countryName, formatNotice } from "../labels";
import { formFromCandidate, toUpdateBody } from "./candidateFormState";

type Profile = Schemas["ParsedProfile"];
type Sourced = Schemas["SourcedText"];
type Notice = Schemas["NoticePeriod"];

export type SuggestionKey = "name" | "email" | "phone" | "linkedinUrl" | "location" | "nationality" | "residenceCountry" | "industry" | "noticePeriod"
  | "currentTitle" | "currentCompany";

export interface Suggestion {
  key: SuggestionKey;
  label: string;
  value: string; // as the profile will show it
  current: string | null; // what the profile has now
  quote: string; // the CV text it came from
  checked: boolean; // ticked by default only when the profile has nothing there
  /** Read two ways (name, email, phone): the AI's reading, beside the rules' (value). */
  other?: Sourced;
}

/** "1 month" -> { value: 1, unit: "month" }. */
export function noticeFrom(text: string): Notice | null {
  const m = /^(\d{1,3}) (day|week|month)$/.exec(text);
  return m ? { value: Number(m[1]), unit: m[2] as Notice["unit"] } : null;
}

/** A date's first moment, or for an end its last ("2024" ends with 2024): a number to compare. */
function bound(value: string | null, end: boolean): number | undefined {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(value ?? "");
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : end ? 12 : 1, m[3] ? Number(m[3]) : end ? 31 : 1];
  return y * 10000 + mo * 100 + d;
}

/**
 * The job the candidate has now: the employer the server identified, else the
 * one marked current, else the latest by its dates (an oldest-first CV), else
 * the first listed. As the server's currentjob.Shown: keep the two alike.
 */
export function latestJob(p: Profile): Profile["experience"][number] | undefined {
  if (p.selectedEmployerIndex !== undefined) return p.experience[p.selectedEmployerIndex];
  const current = p.experience.find((j) => j.current);
  if (current) return current;
  let latest: Profile["experience"][number] | undefined;
  let at = -1;
  for (const j of p.experience) {
    const t = bound(j.endDate, true) ?? bound(j.startDate, false);
    if (t !== undefined && t > at) [latest, at] = [j, t];
  }
  return latest ?? p.experience[0];
}

const same = (a: string | null, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The field a reading read two ways is, as Review details names it. */
const twoWayKey = (f: Schemas["TwoWayField"]): SuggestionKey => (f === "fullName" ? "name" : f);

export function suggestions(p: Profile, c: Candidate): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (key: SuggestionKey, label: string, s: Sourced | null | undefined, current: string | null, shown?: string) => {
    if (!s) return;
    const value = shown ?? s.value;
    const other = p.readTwoWays?.find((t) => twoWayKey(t.field) === key)?.other;
    if (other) { // read two ways: always shown, to be checked
      out.push({ key, label, value, current: current || null, quote: s.quote, checked: !current, other });
      return;
    }
    if (same(current, value)) return; // already on the profile
    out.push({ key, label, value, current: current || null, quote: s.quote, checked: !current });
  };
  add("name", "Name", p.fullName, c.fullName);
  add("email", "Email", p.email, c.email);
  add("phone", "Phone", p.phone, c.phone);
  add("linkedinUrl", "LinkedIn profile", p.linkedinUrl, c.linkedinUrl);
  add("location", "Location", p.location, c.location);
  if (p.nationality) add("nationality", "Nationality", p.nationality, c.nationality && countryName(c.nationality), countryName(p.nationality.value));
  if (p.residenceCountry) {
    add("residenceCountry", "Country of residence", p.residenceCountry, c.residenceCountry && countryName(c.residenceCountry), countryName(p.residenceCountry.value));
  }
  add("industry", "Industry (inferred from the latest employer)", p.industry, c.industry);
  const notice = p.noticePeriod && noticeFrom(p.noticePeriod.value);
  if (notice) add("noticePeriod", "Notice period", p.noticePeriod, c.noticePeriod && formatNotice(c.noticePeriod), formatNotice(notice));
  const job = latestJob(p);
  add("currentTitle", "Current title", job?.title, c.currentTitle);
  add("currentCompany", "Current company", job?.company, c.currentCompany);
  return out;
}

/** The longest a candidate's skill (and so one in the company's list) may be. */
const MAX_SKILL = 60;

/**
 * Skills in the CV that the profile does not have yet. With the company's IT
 * skills list, only those in it (ignoring case), in the list's words: a
 * candidate's skills come from the list. Without it (not read: no
 * settings:read), all that could be in it, as the CV says them; the server
 * says which are not when they are saved.
 */
export function newSkills(p: Profile, c: Candidate, list?: readonly string[]): Sourced[] {
  const have = new Set(c.skills.map((s) => s.toLowerCase()));
  const words = list && new Map(list.map((w) => [w.toLowerCase(), w]));
  return p.skills.filter((s) => !have.has(s.value.toLowerCase())).flatMap((s) => {
    if (!words) return s.value.length <= MAX_SKILL ? [s] : [];
    const word = words.get(s.value.toLowerCase());
    return word && !have.has(word.toLowerCase()) ? [{ ...s, value: word }] : [];
  });
}

/** Skills in the CV that are not in the company's IT skills list (so not offered). */
export function unlistedSkills(p: Profile, list: readonly string[]): string[] {
  const words = new Set(list.map((w) => w.toLowerCase()));
  return p.skills.map((s) => s.value).filter((v) => !words.has(v.toLowerCase()));
}

const digits = (s: string) => s.replace(/\D/g, "");
const nameWords = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean).sort().join(" ");

/**
 * Whether a field read two ways says the same as the profile, as the server
 * compares them: a name's words in any order, a phone's digits with or
 * without its country code ("012-345 6789" is "+60123456789").
 */
export function sameReading(key: SuggestionKey, a: string | null, b: string): boolean {
  if (key === "name") return nameWords(a ?? "") === nameWords(b);
  if (key !== "phone") return same(a, b);
  const p = digits(a ?? "").replace(/^0+/, "");
  const q = digits(b).replace(/^0+/, "");
  const [short, long] = p.length <= q.length ? [p, q] : [q, p];
  return short === long || (short.length >= 8 && long.endsWith(short));
}

/** Of the fields read two ways, those whose AI reading is on the profile already (picked when the review opens). */
export function pickedOnProfile(rows: Suggestion[]): Set<SuggestionKey> {
  return new Set(rows.filter((r) => r.other && !sameReading(r.key, r.current, r.value) && sameReading(r.key, r.current, r.other.value)).map((r) => r.key));
}

/** The CV's reading with the AI's reading in place of the rules' for the fields read two ways picked. */
export function withReadings(p: Profile, picked: ReadonlySet<SuggestionKey>): Profile {
  const out = { ...p };
  for (const t of p.readTwoWays ?? []) {
    if (picked.has(twoWayKey(t.field))) out[t.field] = t.other;
  }
  return out;
}

/** The profile update for the ticked suggestions and skills (sent with the version it was read at). */
export function applyBody(p: Profile, c: Candidate, ticked: Set<SuggestionKey>, skills: string[]): Schemas["CandidateUpdate"] {
  const body = toUpdateBody(formFromCandidate(c), c.version);
  // A legacy scalar suggestion must use the server catalogue adapter, not resend old choices.
  if (ticked.has("industry")) delete body.industrySelections;
  const job = latestJob(p);
  if (ticked.has("name") && p.fullName) {
    const [first, last] = splitName(p.fullName.value);
    body.firstName = first;
    body.lastName = last;
  }
  if (ticked.has("email") && p.email) body.email = p.email.value;
  if (ticked.has("phone") && p.phone) body.phone = p.phone.value;
  if (ticked.has("linkedinUrl") && p.linkedinUrl) body.linkedinUrl = p.linkedinUrl.value;
  if (ticked.has("location") && p.location) body.location = p.location.value;
  if (ticked.has("nationality") && p.nationality) body.nationality = p.nationality.value;
  if (ticked.has("residenceCountry") && p.residenceCountry) body.residenceCountry = p.residenceCountry.value;
  if (ticked.has("industry") && p.industry) body.industry = p.industry.value;
  if (ticked.has("noticePeriod") && p.noticePeriod) body.noticePeriod = noticeFrom(p.noticePeriod.value);
  if (ticked.has("currentTitle") && job?.title) body.currentTitle = job.title.value;
  if (ticked.has("currentCompany") && job?.company) body.currentCompany = job.company.value;
  if (skills.length > 0) body.skills = [...c.skills, ...skills].slice(0, 100);
  return body;
}

/** The CV's work history and education, as the profile stores them. */
export function historyFromProfile(p: Profile): Pick<Schemas["CandidateHistoryUpdate"], "experience" | "education"> {
  return {
    experience: p.experience.slice(0, 50).map((j) => ({
      title: j.title?.value ?? null,
      company: j.company?.value ?? null,
      startDate: j.startDate ?? null,
      endDate: j.current ? null : (j.endDate ?? null),
      current: j.current,
      description: null,
    })),
    education: p.education.slice(0, 20).map((e) => ({
      qualification: e.qualification?.value ?? null,
      institution: e.institution?.value ?? null,
      endYear: e.endYear ?? null,
    })),
  };
}
