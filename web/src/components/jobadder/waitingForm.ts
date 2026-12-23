// The Waiting list's edit form: what each field shows, what JobAdder sent
// beside it, and what a save sends (only the fields that changed, and those
// put back to JobAdder's). The server decides and checks the fields: this
// form shows what it gives, in its order.
import type { Schemas } from "../../api/client";
import { formatDay, JOB_STATUS, PLACEMENT_JOB_TYPE, PLACEMENT_STATUS } from "../../labels";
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
};

/** What a field is chosen from, in HyPlug's own words (none: it is typed). */
export function optionsOf(entity: Entity, field: FieldName): [string, string][] | null {
  if (field === "status") return entity === "jobs" ? Object.entries(JOB_STATUS) : [["active", PLACEMENT_STATUS.active], ["cancelled", PLACEMENT_STATUS.cancelled]];
  if (field === "type") return Object.entries(PLACEMENT_JOB_TYPE);
  return null;
}
/** Chosen from the companies (or a company's contacts) waiting or in HyPlug. */
export const isPicked = (field: FieldName) => field === "company" || field === "contact";
export const isDay = (field: FieldName) => field === "startDate" || field === "endDate";

/** A field as the form holds it. back: put back to JobAdder's (sent as a reset, not as a value). */
export interface Box { text: string; pick: Picked | null; back: boolean }
export type Form = Partial<Record<FieldName, Box>>;

const box = (field: FieldName, value: string | null, shown: string | null, back = false): Box => (isPicked(field)
  ? { text: "", pick: value !== null || shown !== null ? { id: value ?? "", name: shown ?? "(no name)" } : null, back } // no id: JobAdder names one it gave no record of
  : { text: value ?? "", pick: null, back });
/** What Make live writes now. */
export const nowBox = (f: FieldIn) => box(f.field, f.value, f.shown);
/** What JobAdder sent. */
export const sentBox = (f: FieldIn) => box(f.field, f.sent, f.sentShown, true);
const same = (a: Box, b: Box) => a.text === b.text && a.pick?.id === b.pick?.id && a.pick?.name === b.pick?.name;

export const openForm = (fields: FieldIn[]): Form => Object.fromEntries(fields.map((f) => [f.field, nowBox(f)]));

/** Whether a field, as it is in the form, is other than JobAdder's: what it sent is then shown under it. */
export const differs = (f: FieldIn, b: Box) => (f.changed && !b.back) || !same(b, sentBox(f));

/** A value in words, as the field shows it ("": none). */
export function inWordsOf(entity: Entity, field: FieldName, value: string | null, shown: string | null): string {
  if (isPicked(field)) return shown ?? "";
  if (value === null || value === "") return "";
  if (isDay(field)) return formatDay(value);
  const word = optionsOf(entity, field)?.find(([k]) => k === value)?.[1] ?? value;
  return shown && shown.toLowerCase() !== word.toLowerCase() ? `${shown} (read as ${word})` : word; // a status in JobAdder's own word
}

/** A company chosen for a job or contact: the job's contact works at the one before, so goes with it, and comes back with it. With none before, they are left to the server: it keeps them if they work at the one chosen. */
export function withCompany(fields: FieldIn[], form: Form, company: Box): Form {
  const [c, contact] = [fields.find((f) => f.field === "company"), fields.find((f) => f.field === "contact")];
  if (!c || !contact) return { ...form, company };
  const empty: Box = { text: "", pick: null, back: false };
  return { ...form, company, contact: same(company, nowBox(c)) || !nowBox(c).pick ? nowBox(contact) : same(company, sentBox(c)) ? sentBox(contact) : empty };
}

/** What a save sends: only what changed (null: nothing did). A blank is none; a field left alone is never sent, however it was written. */
export function editOf(fields: FieldIn[], form: Form, version: number): Schemas["JobadderWaitingEdit"] | null {
  const set: NonNullable<Schemas["JobadderWaitingEdit"]["set"]> = [];
  const reset: FieldName[] = [];
  for (const f of fields) {
    const b = form[f.field];
    if (!b) continue;
    if (b.back && f.changed) reset.push(f.field);
    else if (!f.locked && !same(b, nowBox(f))) set.push({ field: f.field, value: (isPicked(f.field) ? b.pick?.id : b.text.trim()) || null });
  }
  return set.length || reset.length ? { version, ...(set.length ? { set } : {}), ...(reset.length ? { reset } : {}) } : null;
}
