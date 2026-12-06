// What the company Find HR panel's tests share: a company, a scan of its HR people, who they may be in HyPlug.
import { beforeAll, vi } from "vitest";

import { api, type Company, type Schemas } from "../api/client";
import * as companion from "../companion";
import { ok } from "../test-utils";

/** jsdom has no modal dialogs: call at the top of a test file. */
export function withDialogs() {
  beforeAll(() => {
    if (typeof HTMLDialogElement.prototype.showModal !== "function") {
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
      Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
    }
  });
}

export const company = { id: "comp_1", name: "Maju Bank Berhad", linkedinUrl: "https://www.linkedin.com/company/maju-bank/" } as Company;
export const person = (over: Partial<Schemas["HrScanPerson"]>): Schemas["HrScanPerson"] => ({
  url: "https://www.linkedin.com/in/farah", name: "Farah Aziz", title: "Head of Talent Acquisition", location: "Kuala Lumpur", tier: "A",
  hidden: null, joined: "2023-03", left: null, current: true, contactId: null, contactName: null, duplicateOf: null, duplicateName: null, match: null, emailGuess: null, ...over,
});
export const match = (over: Partial<Schemas["HrScanMatch"]>): Schemas["HrScanMatch"] => ({
  kind: "profile", contactId: "ct_1", name: "Kumar Selvam", title: "HR Director", companyId: "comp_2", companyName: "Contoh Holdings",
  sameCompany: false, email: "kumar@contoh.example", emailCheckStatus: "valid", emailPersonal: false, left: false, more: 0, ...over,
});
export const scan: Schemas["HrScan"] = {
  companyId: "comp_1", linkedinCompanyId: "123", linkedinCompanyName: "Maju Bank", country: "MY", countryName: "Malaysia", geoId: "106808692",
  keywords: ["HR"], queries: ['"HR"'], pages: 3, status: "done", next: null, pagesRead: 3, error: null, startedAt: "2026-11-17T00:00:00Z", updatedAt: "2026-11-17T00:00:00Z",
  people: [
    person({}),
    person({ url: "https://www.linkedin.com/in/daniel", name: "Daniel Lee", title: "HR Business Partner", tier: "B", joined: null, current: null,
      emailGuess: { email: "daniel.lee@majubank.my", pattern: "first.last", matches: 3, of: 3 } }),
    person({ url: "https://www.linkedin.com/in/kumar", name: "Kumar Selvam", tier: "B", contactId: "ct_1", contactName: "Kumar Selvam", match: match({}) }),
    person({ url: "https://www.linkedin.com/in/aisha", name: "Aisha Rahman", tier: "A", duplicateOf: "ct_2", duplicateName: "Nur Aisha binti Rahman",
      match: match({ kind: "similar_name", contactId: "ct_2", name: "Nur Aisha binti Rahman", title: null, companyId: "comp_1", companyName: "Maju Bank Berhad",
        sameCompany: true, email: "aisha@majubank.my", emailCheckStatus: "risky", left: true, more: 1 }) }),
    person({ url: "https://www.linkedin.com/in/nurul", name: "Nurul Huda", title: "HR Intern", tier: "C", hidden: "an intern or trainee" }),
  ],
};

export function serve() {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.2.0" });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path.endsWith("/email-suggestion")
    ? { suggestion: { email: "daniel.lee@majubank.my", pattern: "first.last", matches: 3, of: 3 } }
    : { scan }))) as never);
}
