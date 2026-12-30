// Made-up clients' terms and benefits, and Bola's answers about them (1.299.0),
// as the API gives them: for the tests of the cards, the companion and the voice.
import { vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, testFieldSettings } from "../../test-utils";

type Action = Schemas["AssistantAction"];
type Answer = Schemas["AssistantAnswer"];
type Terms = Schemas["CompanyTerms"];
type Benefits = Schemas["CompanyBenefits"];

/** What HyPlug puts under an answer: whose terms or benefits to show, and which. */
export const shows = (kind: "client_terms" | "client_benefits", companyId: string, company: string, items?: string[], full?: boolean): Action =>
  ({ kind, label: "", candidateId: "", text: "", companyId, company, ...(items ? { items } : {}), ...(full ? { full } : {}) });

export const terms = (over: Partial<Terms> = {}): Terms => ({
  tiers: [{ salaryFrom: null, salaryBelow: null, feePercent: "20", guaranteeDays: 90, paymentTermsDays: 30, remarks: null }],
  salaryCurrency: "MYR", signedOn: "2026-03-02", notes: null, version: 1, updatedAt: "2026-03-02T03:00:00Z", ...over,
});
/** Two rates, by salary. */
export const TWO_RATES = terms({
  tiers: [
    { salaryFrom: null, salaryBelow: "120000", feePercent: "18", guaranteeDays: 60, paymentTermsDays: 14, remarks: null },
    { salaryFrom: "120000", salaryBelow: null, feePercent: "25", guaranteeDays: 90, paymentTermsDays: 30, remarks: "Half on signing" },
  ],
});

const benefit = (key: string, label: string, value: string | null, remarks: string | null = null, byGrade?: { grade: string; value: string }[]) =>
  ({ key, label, value, remarks, ...(byGrade ? { byGrade } : {}) });
export const benefits = (over: Partial<Benefits> = {}): Benefits => ({
  grades: ["Executive", "Manager"],
  benefits: [
    benefit("annual_leave", "Annual leave", null, "Carried forward: up to 5 days", [{ grade: "Executive", value: "16 days" }, { grade: "Manager", value: "20 days" }]),
    benefit("dental_optical", "Dental & optical", "RM 600 a year"),
    benefit("fixed_bonus", "Fixed bonus", null),
  ],
  preOffer: [{ key: "reference_check", label: "Reference check", applies: true, remarks: "Two, one a superior" }, { key: "health_screening", label: "Health screening", applies: null, remarks: null }],
  version: 2, updatedAt: "2026-03-02T03:00:00Z", ...over,
});
/** So much that a line each does not hold it: in short, with a button for the rest. */
export const LONG_BENEFITS = benefits({
  benefits: [
    benefit("annual_leave", "Annual leave", null, "Up to 5 days carried forward, to be used by March of the next year", [{ grade: "Executive", value: "16 days, +1 day every 2 years" }, { grade: "Manager", value: "20 days, +1 day every 2 years" }]),
    benefit("medical", "Medical", "Outpatient: RM 150 a visit at the panel clinics\nHospital: RM 90,000 a year, room RM 300\nMaternity: RM 6,000, after confirmation\nLife cover: 24 months of basic salary"),
    benefit("work_mode", "Work mode", "Hybrid", "3 days in the office"),
  ],
  preOffer: [{ key: "reference_check", label: "Reference check", applies: true, remarks: "Two, one a superior" }, { key: "background_check", label: "Background check", applies: true, remarks: null }],
});
export const NO_TERMS = terms({ tiers: [], signedOn: null, version: 0, updatedAt: null });
export const NO_BENEFITS = benefits({ grades: [], benefits: [], preOffer: [], version: 0, updatedAt: null });

let n = 0;
/** An answer in the chat: HyPlug's own (no model) unless said otherwise. */
export const answered = (question: string, answer: string, actions: Action[], over: Partial<Answer> = {}): Answer => ({
  id: `asa_${String(++n)}`, subjectType: "chat", subjectId: "me", kind: "question", question, status: "done", answer, error: null, model: null, read: null,
  people: [], actions, createdAt: "2026-12-29T03:30:00Z", answeredAt: "2026-12-29T03:30:00Z", ...over,
});

type Saved = Record<string, { terms?: Terms; benefits?: Benefits }>;
/** The API with these clients in it, and whatever else a test needs by its path; what was read of them, in order. */
export function clientele(saved: Saved, rest: Record<string, () => unknown> = {}) {
  const read: string[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, o?: { params?: { path?: { companyId?: string } } }) => {
    const id = o?.params?.path?.companyId ?? "", what = /^\/v1\/companies\/\{companyId\}\/(terms|benefits)$/.exec(path)?.[1] as "terms" | "benefits" | undefined;
    if (what) {
      read.push(`${what} ${id}`);
      const kept = saved[id]?.[what];
      return Promise.resolve(kept ? ok(kept) : failure("NOT_FOUND", "Company not found.", undefined, 404));
    }
    const other = rest[path];
    if (other) return Promise.resolve(other());
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
  return read;
}
