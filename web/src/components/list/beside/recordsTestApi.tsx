// For the tests of what stands beside the lists of contacts and companies:
// made-up records and a pretend API about them.
import { vi } from "vitest";

import { api, type ActivityEntry, type CompanySummary, type ContactSummary, type JobOrderSummary, type Note, type Permission, type Schemas } from "../../../api/client";
import { failure, ok, testFieldSettings, testMe } from "../../../test-utils";

/** What a recruiter may do on these pages. */
export const MAY: Permission[] = [
  "companies:read", "contacts:read", "contacts:create", "jobs:read", "jobs:create", "pipeline:read", "placements:read", "matching:read", "candidates:read", "documents:read",
  "notes:read", "notes:create", "notes.activity:read", "emails:send",
];

export const contactOf = (id: string, fullName: string, more: Partial<ContactSummary> = {}): ContactSummary => ({
  id, fullName, title: "HR Manager", companyId: "comp_1", companyName: "Contoh Berhad", role: "hr", status: "active", email: null, emailCheckStatus: null, mailboxStatus: null,
  mailboxCheckedAt: null, linkedinEmployment: null, phone: null, mobile: null, ownerId: null, ownerName: null, updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z", ...more,
});
export const companyOf = (id: string, name: string, more: Partial<CompanySummary> = {}): CompanySummary => ({
  id, name, type: "client", category: null, industry: null, city: null, country: null, website: null, linkedinUrl: null, ownerId: null, ownerName: null,
  updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z", ...more,
});
export const jobOf = (id: string, title: string, more: Partial<JobOrderSummary> = {}): JobOrderSummary => ({
  id, title, companyId: "comp_1", companyName: "Contoh Berhad", status: "open", location: "Shah Alam", openings: 1, ownerId: null, ownerName: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", ...more,
});
const NOBODY: Schemas["StageCounts"] = { applied: 0, screening: 0, submitted: 0, interview: 0, offer: 0, placed: 0 };
/** Someone an AI's check of a job looked at. */
export const suggested = (candidateId: string, candidateName: string, verdict: string, fit: number) => ({ candidateId, candidateName, currentTitle: "Accountant", rank: 1, snippet: "", scope: { verdict, fit } });

export interface Records {
  contacts: ContactSummary[];
  companies: CompanySummary[];
  /** Every job, whatever became of it. */
  jobs: JobOrderSummary[];
  /** How far each job is. */
  stages: Record<string, Partial<Schemas["StageCounts"]>>;
  notes: Note[];
  changes: ActivityEntry[];
  last: Schemas["LastContacts"]["items"];
  facts: Schemas["CompanyFacts"][];
  /** Who could suit a job, by job. */
  suggestions: Record<string, ReturnType<typeof suggested>[]>;
  permissions: Permission[];
  /** An address that cannot be read. */
  fails: string;
}

export function serveRecords({ contacts = [], companies = [], jobs = [], stages = {}, notes = [], changes = [], last = [], facts = [], suggestions = {}, permissions = MAY, fails }: Partial<Records> = {}) {
  const answer = (path: string, { path: at = {}, query = {} }: { path?: Record<string, string>; query?: Record<string, unknown> }): unknown => {
    switch (path) {
      case "/v1/contacts": return { items: contacts.filter((c) => !query["companyId"] || c.companyId === query["companyId"]), nextCursor: null };
      case "/v1/companies": return { items: companies, nextCursor: null };
      case "/v1/companies/{companyId}": return companies.find((c) => c.id === at["companyId"]);
      case "/v1/jobs": return { items: jobs.filter((j) => j.companyId === query["companyId"] && (!query["status"] || j.status === query["status"])).slice(0, Number(query["limit"])), nextCursor: null };
      case "/v1/pipeline/jobs": return { items: (query["jobId"] as string[]).map((jobId) => ({ jobId, stageCounts: { ...NOBODY, ...stages[jobId] }, waitingCounts: NOBODY, waiting: 0, lastMovedAt: null })) };
      case "/v1/matches/suggestions": return { items: suggestions[query["jobId"] as string] ?? [], dismissed: [], needsText: false, scopeCheck: { checked: 1, waiting: 0, failed: 0 } };
      case "/v1/notes": return { items: notes.filter((n) => n.subjectId === query["subjectId"]), hiddenSensitive: 0 };
      case "/v1/activity": return { items: changes };
      case "/v1/me": return testMe(permissions);
      case "/v1/settings/fields": return testFieldSettings();
      default: return { items: [], fields: [] };
    }
  };
  const reads = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: object }) => Promise.resolve(path === fails ? failure("INTERNAL", "Something went wrong.", undefined, 500) : ok(answer(path, init?.params ?? {})))) as never);
  const writes = vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { ids?: string[] } }) => {
    const asked = init?.body?.ids ?? [];
    return Promise.resolve(ok(path === "/v1/notes/last-contacts" ? { items: last.filter((x) => asked.includes(x.id)) }
      : path === "/v1/companies/facts" ? { items: facts.filter((x) => asked.includes(x.id)) }
      : path.endsWith("/counts") ? { counts: [] } : { id: "made_1" }));
  }) as never);
  /** What was asked of an address, by its query. */
  const asked = (path: string) => reads.mock.calls.filter((c) => (c[0] as string) === path).map((c) => (c[1] as { params?: { query?: Record<string, unknown> } } | undefined)?.params?.query ?? {});
  /** What was sent to an address. */
  const sent = (path: string) => writes.mock.calls.filter((c) => (c[0] as string) === path).map((c) => (c[1] as { body?: unknown } | undefined)?.body);
  return { reads, writes, asked, sent };
}
