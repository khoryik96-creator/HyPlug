// Made-up records for the Waiting list's tests, answers to its reads and
// changes, and what its tests press.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok } from "../../test-utils";

export type Item = Schemas["JobadderWaitingItem"];
export type List = Schemas["JobadderWaitingList"];
export type WaitingRecord = Schemas["JobadderWaitingRecord"];
export type FieldIn = Schemas["JobadderWaitingField"];
export type Query = { entity: string; view?: string; bucket?: string; q?: string; after?: number };

export const id = (letter: string) => `jar_01macb0000000000000000000${letter}`;

export const item = (over: Partial<Item>): Item => ({
  id: id("a"), jobadderId: "1101", entity: "contacts", name: "Dana Lim", company: null, position: null, email: null,
  phone: null, website: null, industry: null, location: null, status: null, date: null, job: null, lastActive: null, jobs: null, placements: null,
  bucket: null, score: null, reasons: [], keptBack: false, stays: null, forgotten: false, edited: false, leftOut: null, ...over,
});

export const DANA = item({ company: "Northwind Trading Sdn Bhd", position: "Head of Talent", email: "dana.lim@northwind.example", phone: "+60 12-555 1101",
  lastActive: "2023-11-01", jobs: 2, placements: 1, bucket: "keep", score: 92, reasons: ["active in the last 3 years", "1 placement on their jobs"] });
export const ARIF = item({ id: id("b"), jobadderId: "1102", name: "Arif Rahman", email: "arif.rahman@gmail.com", bucket: "check",
  jobs: 0, placements: 0, reasons: ["a personal email (gmail.com), not their company's"] });
export const MEI = item({ id: id("d"), jobadderId: "1103", name: "Mei Tan", leftOut: { by: "Farah Aziz", at: "2026-12-22T04:00:00Z" } });
export const NORTHWIND = item({ id: id("c"), entity: "companies", jobadderId: "1001", name: "Northwind Trading Sdn Bhd",
  industry: "Wholesale", location: "Petaling Jaya, Selangor", website: "https://www.northwind.example" });
export const DRIVER = item({ id: id("e"), entity: "jobs", jobadderId: "3001", name: "Warehouse Lead", company: "Northwind Trading Sdn Bhd", status: "Open" });

export const list = (items: Item[], over: Partial<List> = {}): List => ({
  counts: { companies: 2, contacts: 55, jobs: 1, placements: 1 }, leftOut: { companies: 0, contacts: 0, jobs: 0, placements: 0 },
  buckets: { keep: 1, check: 1, moved: 1, dead: 52, unsorted: 0 },
  items, matched: items.length, next: null, ...over,
});

export const field = (name: FieldIn["field"], value: string | null, over: Partial<FieldIn> = {}): FieldIn => ({
  field: name, value, sent: value, shown: null, sentShown: null, changed: false, required: false, hidesMoney: false, locked: false, ...over,
});
export const record = (over: Partial<WaitingRecord> = {}): WaitingRecord => ({
  item: DANA, inHyplug: null, version: 0, editedBy: null, editedAt: null, editable: [],
  fields: [{ path: ["firstName"], value: "Dana" }, { path: ["company", "companyId"], value: "1001" }], ...over,
});

/** Dana Lim, whose email was changed here already. */
export const CONTACT = record({ version: 2, editable: [
  field("firstName", "Dana", { required: true }), field("lastName", "Lim"), field("position", "Head of Talent"),
  field("company", id("c"), { shown: "Northwind Trading Sdn Bhd", sentShown: "Northwind Trading Sdn Bhd", required: true }),
  field("email", "dana@bluewater.example", { sent: "dana.lim@northwind.example", changed: true }),
  field("mobile", "+60 12-555 1101"), field("phone", null),
], editedBy: "Farah Aziz", editedAt: "2026-12-22T04:00:00Z" });

/** Nothing stays with what is left out. */
export const STAYING: Schemas["JobadderWaitingStaying"] = { contacts: 0, jobs: 0, placements: 0, buckets: { keep: 0, check: 0, moved: 0, dead: 0, unsorted: 0 } };

/** Answers each kind's list by its query, a record's details, and what a contact or job can be put on. */
export function serve(answer: (q: Query) => List = (q) => (q.entity === "companies" ? list([NORTHWIND]) : list([DANA, ARIF])),
  one: (recordId: string) => WaitingRecord = () => record(), choices: (q: Record<string, string>) => Schemas["JobadderWaitingChoice"][] = () => []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { query?: Query; path?: { recordId: string } } }) => {
    if (path === "/v1/jobadder/transfer/waiting/{recordId}") return Promise.resolve(ok(one(init.params.path?.recordId ?? "")));
    if (path === "/v1/jobadder/transfer/waiting/choices") return Promise.resolve(ok({ items: choices(init.params.query as unknown as Record<string, string>) }));
    if (path === "/v1/jobadder/transfer/waiting/staying") return Promise.resolve(ok(STAYING));
    if (path === "/v1/candidates/phone-reading") return Promise.resolve(ok({ e164: null, nextDoor: false }));
    return Promise.resolve(ok(answer(init.params.query ?? { entity: "contacts" })));
  }) as never);
}

/** The queries the list was asked for, in order. */
export const queries = (get: ReturnType<typeof serve>) =>
  get.mock.calls.filter((c) => c[0] === "/v1/jobadder/transfer/waiting").map((c) => (c[1] as { params: { query: Query } }).params.query);

const NOTHING = { count: 1, contacts: 0, jobs: 0, placements: 0, invoices: 0, jobsWithoutContact: 0 };
/** Answers the changes: what leaving out keeps in the archive, then that it was done (or as told). */
export function change(over: { check?: Partial<Schemas["JobadderLeaveOutCheck"]>; leave?: () => unknown; put?: () => unknown } = {}) {
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { ids?: string[]; match?: { matched: number } } }) => {
    const count = init.body.ids?.length ?? init.body.match?.matched ?? 3;
    if (path.endsWith("/check")) return Promise.resolve(ok({ ...NOTHING, count, ...over.check }));
    if (path.endsWith("/leave-out")) return Promise.resolve(over.leave?.() ?? ok({ count, change: "jlo_01macb0000000000000000000z" }));
    return Promise.resolve(over.put?.() ?? ok({ count, change: null }));
  }) as never);
}
const GOES: Schemas["JobadderWaitingCounts"] = { companies: 0, contacts: 0, jobs: 0, placements: 0 };
export const goes = (over: Partial<typeof GOES>) => ({ ...GOES, ...over });
/** Answers making some records live: what goes with them, then the run it starts. */
export function making(check: Partial<Schemas["JobadderMakeLiveCheck"]>, start: () => unknown = () => ok({})) {
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(path.endsWith("/make-live/check")
    ? ok({ count: 1, goes: GOES, withAll: check.goes ?? GOES, stays: 0, ...check }) : start())) as never);
}
/** The bodies sent to one of the changes ("leave-out", "put-back", "leave-out/check"). */
export const sent = (post: ReturnType<typeof change>, what: string) =>
  post.mock.calls.filter((c) => c[0] === `/v1/jobadder/transfer/waiting/${what}`).map((c) => (c[1] as { body: unknown }).body);

/** jsdom shows no dialogs by itself. */
export function dialogsWork() {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
}

export const box = (name: string) => screen.findByRole<HTMLInputElement>("checkbox", { name });
export const press = async (name: string) => { fireEvent.click(await screen.findByRole("button", { name })); };
/** The bar over the list once anything is ticked. */
export const bar = () => screen.queryByRole("group", { name: "Ticked" });
/** The confirm's own Leave out, once what goes with it is known. */
export const confirm = async (title: string) => {
  const dialog = await screen.findByRole("dialog", { name: title });
  const yes = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Leave out" });
  await waitFor(() => { expect(yes.disabled).toBe(false); });
  return { dialog, yes };
};
