// For the tests of the CVs beside the list: made-up people with their CVs, a
// pretend API about them, and the Candidates page opened on its CVs.
import { vi } from "vitest";

import { api, type ActivityEntry, type Document, type Note, type Permission, type Schemas } from "../../api/client";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../../test-utils";
import { CandidateList } from "../CandidateList";

type Summary = Schemas["CandidateSummary"];
type Hit = Schemas["CandidateSearchHit"];

/** What a recruiter may do beside a CV. */
export const CAN: Permission[] = [...RECRUITER, "notes:read", "notes:create", "notes.activity:read", "pipeline:read", "interviews:read", "cvformats:create"];

export const person = (id: string, fullName: string, more: Partial<Summary> = {}): Summary => ({
  id, fullName, email: null, phone: null, altEmail: null, altPhone: null, currentTitle: "Accountant", currentCompany: "Maju Foods Bhd", location: "Shah Alam",
  tags: [], updatedAt: "2026-11-01T00:00:00Z", availability: null, availabilitySince: null, noticePeriod: { value: 1, unit: "month" },
  currentSalary: { amount: "6200", currency: "MYR", period: "month" }, expectedSalary: { min: "7800", currency: "MYR", period: "month" }, salaryRestricted: false,
  workAuthorizationStatus: "local", workAuthorizationBasis: null, nationality: null, residenceCountry: null, source: null, industry: null, ...more,
});
export const dana = person("cand_1", "Dana Lim", { phone: "+60 12-345 6789", availability: "looking" });
export const arif = person("cand_2", "Arif Rahman", { salaryRestricted: true, currentSalary: null, expectedSalary: null });
export const mei = person("cand_3", "Mei Tan", { noticePeriod: null });

/** Someone's CV: words alone, unless told otherwise. */
export const cvOf = (candidateId: string, more: Partial<Document> = {}): Document => ({
  id: `doc_${candidateId}`, candidateId, source: "original", uploadedAs: "cv", main: true, fileName: `cv-${candidateId}.txt`, contentType: "text/plain", sizeBytes: 10,
  sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseStatus: "parsed", parseError: null,
  readingJob: null, pdfStatus: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", ...more,
} as Document);
export const pdfOf = (candidateId: string, more: Partial<Document> = {}) => cvOf(candidateId, { fileName: `cv-${candidateId}.pdf`, contentType: "application/pdf", ...more });

export const noteOn = (subjectId: string, body: string, more: Partial<Note> = {}): Note => ({
  id: `note_${body.slice(0, 5)}`, subjectType: "candidate", subjectId, kind: "general", body, sensitive: false, authorId: "usr_9", authorName: "Bea Lim",
  createdAt: "2026-12-01T09:00:00Z", mentions: [], attendees: [], version: 1, ...more,
});

export interface Answers {
  people: Summary[];
  /** Their CVs, by person: one of words alone unless given. */
  docs: Record<string, Document[]>;
  notes: Note[];
  changes: ActivityEntry[];
  jobs: Schemas["Application"][];
  /** Answers of its own to an address, before all others. */
  get: (path: string, params: { path?: Record<string, string>; query?: Record<string, unknown> }) => unknown;
  /** Whom a search finds: everyone unless given. */
  found: (body: Schemas["CandidateSearch"]) => Partial<Schemas["CandidateSearchPage"]>;
  permissions: Permission[];
}

export const hitOf = (candidate: Summary, more: Partial<Hit> = {}): Hit => ({ candidate, matchedIn: [], cvSnippet: null, ...more });

export function serve({ people = [dana, arif, mei], docs = {}, notes = [], changes = [], jobs = [], get, found, permissions = CAN }: Partial<Answers> = {}) {
  const docsOf = (id: string) => docs[id] ?? [cvOf(id)];
  const all = () => people.flatMap((p) => docsOf(p.id));
  const answer = (path: string, params: { path?: Record<string, string>; query?: Record<string, unknown> }): unknown => {
    const own = get?.(path, params);
    if (own !== undefined) return own;
    const { candidateId = "", documentId = "" } = params.path ?? {};
    switch (path) {
      case "/v1/candidates": return { items: people, nextCursor: null };
      case "/v1/candidates/{candidateId}/documents": return { items: docsOf(candidateId) };
      case "/v1/documents/{documentId}": { const d = all().find((x) => x.id === documentId); return { ...d, extractedText: `the CV of ${d?.candidateId ?? "nobody"}` }; }
      case "/v1/documents/{documentId}/highlights": return { parts: [{ text: "before ", match: false }, { text: String(params.query?.["boolean"]), match: true }], matches: 1 };
      case "/v1/candidates/{candidateId}/applications": return { items: jobs.filter((a) => a.candidateId === candidateId) };
      case "/v1/notes": return { items: notes.filter((n) => n.subjectId === params.query?.["subjectId"]), hiddenSensitive: 0 };
      case "/v1/activity": return { items: changes };
      case "/v1/jobs": return { items: [{ id: "job_1", title: "Finance Manager", companyName: "Contoh Berhad" }], nextCursor: null };
      case "/v1/me": return testMe(permissions);
      case "/v1/me/preferences": return { candidateColumns: null };
      case "/v1/settings/fields": return testFieldSettings();
      case "/v1/email-templates": return { items: [], fields: [] };
      default: return { items: [], tags: [], skills: [], industries: [], specializations: [], certifications: [] };
    }
  };
  const reads = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: object }) => Promise.resolve(ok(answer(path, init?.params ?? {})))) as never);
  const writes = vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: unknown }) => Promise.resolve(ok(path === "/v1/candidates/search"
    ? { items: people.map((p) => hitOf(p)), nextCursor: null, terms: [], ...found?.(init?.body as Schemas["CandidateSearch"]) }
    : path === "/v1/candidates/counts" ? { counts: (init?.body as { searches: unknown[] }).searches.map((_, i) => 100 * (i + 1)) }
    : { id: "made_1" }))) as never);
  return { reads, writes, searches: () => writes.mock.calls.filter((c) => (c[0] as string) === "/v1/candidates/search").map((c) => (c[1] as { body: Schemas["CandidateSearch"] }).body) };
}

/** The page on its CVs, as someone with these permissions sees it. */
export function openCvs(more: Partial<Parameters<typeof CandidateList>[0]> = {}) {
  localStorage.setItem("hiringplug.candidates.openAs", "resume");
  return renderWithClient(<CandidateList canSeeSalary canEmail canAddToJob canFolders canImport permissions={CAN} {...more} />);
}
