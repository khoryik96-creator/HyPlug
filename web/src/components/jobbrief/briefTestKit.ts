// What the tests of the job brief share: a made-up client with calls tagged Job brief, and a server that keeps which of
// them the job uses.
import { vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok } from "../../test-utils";
import type { BriefCall } from "./briefsRead";

const MEI = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", name: "Mei Tan", title: "HR Manager" };
const RAVI = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w8", name: "Ravi Kumar" }; // no title written
export const job = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Finance Manager", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Northwind Trading",
  contactId: MEI.id, contactName: MEI.name } as unknown as Schemas["JobOrder"];

const call = (over: Partial<BriefCall>): BriefCall => ({ noteId: "note_1", kind: "client_meeting", body: "Roles discussed: Finance Manager", sensitive: false,
  authorName: "Aina Yusof", createdAt: "2026-12-10T04:00:00Z", mentions: [], attendees: [], contact: MEI, used: false, ...over });
export const meeting = call({ noteId: "note_meeting", body: "Roles discussed: - Finance Manager, leads six people\n- Payroll clerk\nNext steps: Send two profiles", attendees: [{ id: "usr_2", name: "Ben Tan" }] });
export const bd = call({ noteId: "note_bd", kind: "bd_call", contact: RAVI, createdAt: "2026-12-04T04:00:00Z", body: "Hiring needs: - SAP S/4HANA\n- Fluent in Malay" });
export const update = call({ noteId: "note_update", kind: "update_call", createdAt: "2026-12-01T04:00:00Z", body: "Call on 30 Nov 2026 by Ben Tan\n\nNew needs: Someone calm" });

/** The server: the calls it knows (newest first), using and dropping them as asked: refused, or answered late, when the test says. */
export function serveBriefs(first: BriefCall[]) {
  const at = { calls: first, refuse: false, until: Promise.resolve(), sent: [] as string[] };
  const get = vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ items: at.calls }))) as never);
  const change = (used: boolean) => (async (_path: string, { params }: { params: { path: { jobId: string; noteId: string } } }) => {
    const { jobId, noteId } = params.path;
    at.sent.push(`${used ? "use" : "drop"} ${noteId} ${jobId === job.id ? "for the job" : jobId}`);
    await at.until;
    if (at.refuse) return failure("JOB_BRIEF_NOT_USABLE", "This call is not tagged Job brief any more.", undefined, 422);
    at.calls = at.calls.map((c) => (c.noteId === noteId ? { ...c, used } : c));
    return { response: new Response(null, { status: 204 }) };
  }) as never;
  vi.spyOn(api, "PUT").mockImplementation(change(true));
  vi.spyOn(api, "DELETE").mockImplementation(change(false));
  return { at, get };
}
