// The Waiting list's edit form: what each field shows, what JobAdder sent
// beside it, and what a save sends (only the fields that changed, and those
// put back to JobAdder's). The server decides and checks the fields: this
// form shows what it gives, in its order.
import type { Schemas } from "../../api/client";
import { COMPANY_SIZE, countryName, formatDay, JOB_STATUS, PLACEMENT_JOB_TYPE, PLACEMENT_STATUS } from "../../labels";
import type { Picked } from "../SearchPicker";
import type { Entity } from "./waitingQuery";

export type WaitingRecord = Schemas["JobadderWaitingRecord"];
export type FieldIn = Schemas["JobadderWaitingField"];
export type FieldName = Schemas["JobadderWaitingFieldName"];

export const FIELD_LABEL: Record<FieldName, string> = {
  name: "Name", website: "Website", phone: "Phone",
  firstName: "First name", lastName: "Last name", position: "Position", company: "Company", email: "Email", mobile: "Mobile",
  title: "Title", contact: "Contact", location: "Location", status: "Status", description: "Description",
  startDate: "Starts", endDate: "Ends", jobTitle: "Job title", companyName: "Company name", type: "Type", guaranteeDays: "Guarantee (days)",
  category: "Category", linkedinUrl: "LinkedIn page", industry: "Industry", size: "Size", address: "Address", city: "City", country: "Country", about: "About",
};

/** The company categories set up in Settings: each one's key and words. */
export type Categories = [string, string][];

/** What a field is chosen from, in HyPlug's own words (null: it is typed). A company's country has a list of its own (CountryOptions). */
export function optionsOf(entity: Entity, field: FieldName, categories: Categories = []): [string, string][] | null {
  if (field === "category") return [["", "None"], ...categories];
  if (field === "size") return [["", "—"], ...Object.entries(COMPANY_SIZE)];
  if (field === "status") return entity === "jobs" ? Object.entries(JOB_STATUS) : [["active", PLACEMENT_STATUS.active], ["cancelled", PLACEMENT_STATUS.cancelled]];
  if (field === "type") return Object.entries(PLACEMENT_JOB_TYPE);
  return null;
}
/** Chosen from the companies (or a company's contacts) waiting or in HyPlug. */
export const isPicked = (field: FieldName) => field === "company" || field === "contact";
export const isDay = (field: FieldName) => field === "startDate" || field === "endDate";
/** A text of several lines: its rows. */
export const ROWS: Partial<Record<FieldName, number>> = { description: 8, about: 4, address: 2 };

/** A field as the form holds it. back: put back to JobAdder's (sent as a reset, not as a value). A company or contact not chosen yet: `open` once Change was pressed, `text` what is typed to find one. */
export interface Box { text: string; pick: Picked | null; back: boolean; open?: boolean }
/** No contact, chosen as such. */
export const NO_CONTACT: Picked = { id: "", name: "No contact" };
export type Form = Partial<Record<FieldName, Box>>;

const box = (field: FieldName, value: string | null, shown: string | null, back = false): Box => (isPicked(field)
  ? { text: "", pick: value !== null || shown !== null ? { id: value ?? "", name: shown ?? "(no name)" } : null, back } // no id: JobAdder names one it gave no record of
  : { text: value ?? "", pick: null, back });
/** What Make live writes now. */
export const nowBox = (f: FieldIn) => box(f.field, f.value, f.shown);
/** What JobAdder sent. */
export const sentBox = (f: FieldIn) => box(f.field, f.sent, f.sentShown, true);
const pickOf = (b: Box) => (b.pick === NO_CONTACT ? null : b.pick);
const same = (field: FieldName, a: Box, b: Box) => (isPicked(field) ? pickOf(a)?.id === pickOf(b)?.id && pickOf(a)?.name === pickOf(b)?.name : a.text === b.text);

export const openForm = (fields: FieldIn[]): Form => Object.fromEntries(fields.map((f) => [f.field, nowBox(f)]));

/** Whether a field, as it is in the form, is other than JobAdder's: what it sent is then shown under it. */
export const differs = (f: FieldIn, b: Box) => (f.changed && !b.back) || !same(f.field, b, sentBox(f));

/** A value in words, as the field shows it ("": none). */
export function inWordsOf(entity: Entity, field: FieldName, value: string | null, shown: string | null, categories?: Categories): string {
  if (isPicked(field)) return shown ?? "";
  if (value === null || value === "") return "";
  if (isDay(field)) return formatDay(value);
  if (field === "country") return countryName(value);
  const word = optionsOf(entity, field, categories)?.find(([k]) => k === value)?.[1] ?? value;
  return shown && shown.toLowerCase() !== word.toLowerCase() ? `${shown} (read as ${word})` : word; // a status or category in JobAdder's own words
}

/** A company chosen for a job or contact: the job's contact works at the one before, so goes with it, and comes back with it. With none before, they are left to the server: it keeps them if they work at the one chosen. */
export function withCompany(fields: FieldIn[], form: Form, company: Box): Form {
  const [c, contact] = [fields.find((f) => f.field === "company"), fields.find((f) => f.field === "contact")];
  if (!c || !contact) return { ...form, company };
  const empty: Box = { text: "", pick: null, back: false };
  const is = (b: Box) => same("company", company, b);
  return { ...form, company, contact: is(nowBox(c)) || !nowBox(c).pick ? nowBox(contact) : is(sentBox(c)) ? sentBox(contact) : empty };
}

/** A company or contact still being chosen: Change was pressed, or a search typed, and nothing chosen. A save then would empty the field, or leave out what was meant. */
export function unchosen(fields: FieldIn[], form: Form): Partial<Record<FieldName, string>> {
  const wrong = (["company", "contact"] as const).flatMap((k) => {
    const b = form[k];
    if (!b || b.pick || !(b.open || b.text.trim()) || !fields.some((f) => f.field === k)) return [];
    return [[k, k === "company" ? "Choose a company from the list." : b.open ? "Choose a contact from the list, or No contact." : "Choose a contact from the list, or empty the search."]];
  });
  return Object.fromEntries(wrong) as Partial<Record<FieldName, string>>;
}

/** What a save sends: only what changed (null: nothing did). A blank is none; a field left alone is never sent, however it was written.
 * With another company, a job's contact shown is sent as well, changed or not: the server then says when they do not work there, rather than going on without them. */
export function editOf(fields: FieldIn[], form: Form, version: number): Schemas["JobadderWaitingEdit"] | null {
  const set: NonNullable<Schemas["JobadderWaitingEdit"]["set"]> = [];
  const reset: FieldName[] = [];
  for (const f of fields) {
    const b = form[f.field];
    if (!b) continue;
    if (b.back && f.changed) reset.push(f.field);
    else if (!f.locked && !same(f.field, b, nowBox(f))) set.push({ field: f.field, value: (isPicked(f.field) ? b.pick?.id : b.text.trim()) || null });
  }
  const sends = (field: FieldName) => reset.includes(field) || set.some((s) => s.field === field);
  const contact = form.contact && pickOf(form.contact);
  if (contact && sends("company") && !sends("contact")) {
    if (contact.id) set.push({ field: "contact", value: contact.id });
    else reset.push("contact"); // JobAdder names one it gave no record of
  }
  return set.length || reset.length ? { version, ...(set.length ? { set } : {}), ...(reset.length ? { reset } : {}) } : null;
}
