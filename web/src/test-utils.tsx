// Helpers for component tests: a fresh query client per test, sample data, and
// the result shapes the API client (openapi-fetch) resolves to, for mocks.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { ReactElement } from "react";

import { api, type Candidate, type ErrorBody, type Me, type Permission, type Schemas } from "./api/client";

export function testCandidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 3, firstName: "Siti", lastName: "Aisyah", fullName: "Siti Aisyah",
    email: "siti@example.com", phone: null, altEmail: null, altPhone: null, linkedinUrl: null, availability: null, availabilitySince: null, nationality: "MY", residenceCountry: null, workAuthorization: null,
    noticePeriod: { value: 1, unit: "month" }, industry: null, specialization: null, currentTitle: "Accountant",
    currentCompany: null, location: null, source: "jobstreet", tags: [], skills: [], certifications: [], experience: [], education: [], restrictedFields: [],
    ownerId: null, ownerName: null,
    createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

export function testMe(permissions: Permission[]): Me {
  return {
    user: { id: "usr_01jbz6w0m0k8q9x2r3s4t5v6w7", email: "demo@example.com", name: "Demo" },
    tenant: { id: "ten_01jbz6w0m0k8q9x2r3s4t5v6w7", name: "Demo company", careersSlug: "demo-company" },
    role: "recruiter",
    permissions,
    hasPassword: true,
    microsoftSignIn: false,
    microsoftLinked: false,
    timeZone: "Asia/Kuala_Lumpur",
  };
}

export const RECRUITER: Permission[] = [
  "candidates:read", "candidates:create", "candidates:update",
  "candidates.compensation:read", "candidates.compensation:update", "documents:read", "documents:create",
  // A recruiter changes these by default (Settings › Roles and access may take them away).
  "candidates.status:update", "contacts.role:update", "companies.category:update",
];

/** What an API client call resolves to on success. */
export function ok(data: unknown): never {
  return { data, error: undefined, response: new Response(null, { status: 200 }) } as never;
}

/** What an API client call resolves to for an error response. */
export function failure(
  code: ErrorBody["error"]["code"], message: string, details?: Record<string, unknown>, status = 400,
): never {
  const error: ErrorBody = { error: { code, message, requestId: "req_test", ...(details ? { details } : {}) } };
  return { data: undefined, error, response: new Response(null, { status }) } as never;
}

/** A VALIDATION_FAILED response naming one field. */
export function invalidField(field: string, message: string): never {
  return failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field, message }] });
}

/** Renders with a fresh query client that, like the app's, does not retry. */
export function renderWithClient(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["industries"], testIndustryCatalogue());
  client.setQueryData(["industries", "counts"], testIndustryCatalogue()); // Settings › Industries
  client.setQueryDefaults(["industries"], { staleTime: Infinity });
  const wrap = (node: ReactElement) => <QueryClientProvider client={client}>{node}</QueryClientProvider>;
  const result = render(wrap(ui));
  return { client, rerender: (next: ReactElement) => { result.rerender(wrap(next)); } };
}

/** What a page sends to POST `path`, alone: its other posts (the views' counts, the last contacts) get an empty answer. */
export function postsTo(path: string) {
  const sent = vi.fn();
  vi.spyOn(api, "POST").mockImplementation(((to: string, init: unknown) => (to === path ? sent(to, init) as unknown : Promise.resolve(ok({ items: [] })))) as never);
  return sent;
}

/** The body of a mocked API call (calls[n][1].body), whatever the endpoint. */
export function sentBody(mock: { mock: { calls: unknown[][] } }, call = 0): unknown {
  const init = mock.mock.calls[call]?.[1] as { body?: unknown } | undefined;
  return init?.body;
}

/** The name a call's form gives the call it saves, whatever it is (components/saveKey.ts). */
export const A_SAVE_KEY: unknown = expect.stringMatching(/^[0-9a-f]{32}$/);

/** The settings a company starts with (GET /v1/settings/fields), optionally with mandatory fields. */
export function testFieldSettings(mandatory: { form: "candidate" | "job" | "contact" | "company"; field: string }[] = []): never {
  const list = (name: string, label: string, kind: "open" | "fixed", pairs: [string, string, string?][], hints = false) =>
    ({ name, label, kind, hints, version: `${name}-v1`, options: pairs.map(([key, l, hint]) => ({ key, label: l, hint: hint ?? null, hidden: false, builtIn: true })) });
  return {
    lists: [
      list("candidate_source", "Candidate source", "open", [["jobstreet", "JobStreet"], ["linkedin", "LinkedIn"], ["referral", "Referral"], ["careers_page", "Careers page"], ["direct", "Direct"], ["other", "Other"]]),
      list("notice_period", "Notice period", "open", [["0_day", "Immediately"], ["2_week", "2 weeks"], ["1_month", "1 month"], ["3_month", "3 months"]]),
      list("industry", "Industry", "open", [["Financial Services", "Financial Services"], ["FMCG", "FMCG"]]),
      list("work_type", "Work type", "fixed", [["full_time", "Full time"], ["contract", "Contract"]]),
      list("work_arrangement", "Work arrangement", "fixed", [["onsite", "On site"], ["hybrid", "Hybrid"], ["remote", "Remote"]]),
      list("company_benefits", "Company benefits", "open", [
        ["annual_leave", "Annual leave", "If it grows with service or grade, give the detail"], ["dental_optical", "Dental & optical"],
        ["fixed_bonus", "Fixed bonus", "13th, 13.5 or 14th month; any specific clause"],
      ], true),
      list("pre_offer_process", "Pre-offer process", "open", [
        ["reference_check", "Reference check", "How many, and which referees (superior/peers)"], ["health_screening", "Health screening"],
      ], true),
      { ...list("contact_role", "Contact roles", "open", [["hiring_manager", "Hiring manager"], ["hr", "HR"], ["director", "Director"]]), colors: true,
        options: [["hiring_manager", "Hiring manager", "#2563eb"], ["hr", "HR", "#db2777"], ["director", "Director", "#0d9488"]]
          .map(([key, l, color]) => ({ key, label: l, hint: null, color, hidden: false, builtIn: key !== "director" })) },
      list("specialization", "Specialization", "open", [["Cybersecurity", "Cybersecurity"], ["Accounting & Finance", "Accounting & Finance"]]),
      list("it_skill", "IT skills", "open", [["Java", "Java"], ["Python", "Python"], ["SAP", "SAP"]]),
      list("certification", "Professional certifications", "open", [["ACCA", "ACCA"], ["CISCO", "CISCO"]]),
    ],
    mandatory: mandatory.map((m) => ({ ...m, label: m.field, mandatory: true, alwaysRequired: false })),
  } as never;
}

/** Synthetic shared catalogue for form tests. Recognition and CRUD tests mock their own requests. */
export function testIndustryCatalogue() {
  return { version: 1, items: [
    { id: "industry_bank", label: "Financial Services", aliases: [], retired: false, candidateCount: 0, companyCount: 0 },
    { id: "industry_banking", parentId: "industry_bank", label: "FSI – Banking", aliases: ["banking"], retired: false, candidateCount: 0, companyCount: 0 },
    { id: "industry_it", label: "Information Technology & Services", aliases: [], retired: false, candidateCount: 0, companyCount: 0 },
    { id: "industry_erp", parentId: "industry_it", label: "Tech – ERP/CRM/HCM/Application", aliases: ["SAP"], retired: false, candidateCount: 0, companyCount: 0 },
    { id: "industry_education", label: "Education", aliases: [], retired: false, candidateCount: 0, companyCount: 0 },
  ] };
}

/** jsdom lays nothing out: draws each table heading 100 pixels wide, in the order shown. */
export function drawHeadings() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element) {
    const i = [...document.querySelectorAll("thead th")].indexOf(this);
    return { left: i * 100, right: i * 100 + 100, width: 100, top: 0, bottom: 30, height: 30, x: i * 100, y: 0, toJSON: () => ({}) };
  });
}

/**
 * A fake LinkedIn companion bridge: answers the page like the extension's
 * bridge.js. Returns what was asked, how to answer later, and how to stop it.
 */
export function fakeCompanion(answer: (action: string, args: Record<string, unknown>) => { result?: unknown; error?: string } | null, version = "1.1.0", store = false) {
  const asked: { id: string; action: string; args: Record<string, unknown> }[] = [];
  // As a browser delivers the bridge's window.postMessage (jsdom leaves origin and source empty).
  const send = (m: object) => {
    setTimeout(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { source: "hiringplug-companion", ...m }, origin: window.location.origin, source: window }));
    }, 0);
  };
  const listen = (e: MessageEvent) => {
    const m = e.data as { source?: string; type?: string; id?: string; action?: string; args?: Record<string, unknown> };
    if (m.source !== "hiringplug-app") return;
    if (m.type === "hello") send({ type: "ready", version, store }); // store: installed from the Chrome Web Store
    if (m.type === "call" && m.action && m.args) {
      asked.push({ id: m.id ?? "", action: m.action, args: m.args });
      const reply = answer(m.action, m.args); // null: no answer yet (reply later)
      if (reply) send({ type: "reply", id: m.id, ...reply });
    }
  };
  window.addEventListener("message", listen);
  return {
    asked,
    stop: () => { window.removeEventListener("message", listen); },
    /** Answers a call later, as a slow read would. */
    reply: (id: string, reply: { result?: unknown; error?: string }) => { send({ type: "reply", id, ...reply }); },
  };
}

/** An expense claim, ready to submit (read from a Grab receipt). */
export function testClaim(over: Partial<Schemas["Claim"]> = {}): Schemas["Claim"] {
  return {
    id: "clm_ready", userId: "usr_1", userName: "Aisyah Rahman", status: "draft", ocrStatus: "done", ocrError: null, fileName: "grab.png",
    contentType: "image/png", sizeBytes: 100, receiptDate: "2026-11-03", amount: "23.00", currency: "MYR", merchant: "Grab",
    receiptType: "grab_fare", claimType: "travel", purpose: "Meeting Acme", link: null, fromReceipt: ["amount", "merchant", "receiptType"],
    missing: [], claimedAt: null, reviewedAt: null, reviewedByName: null, reviewNote: null, paidAt: null, version: 3,
    upload: { status: "none", path: null, url: null, error: null, uploadedAt: null },
    createdAt: "2026-11-03T01:00:00Z", updatedAt: "2026-11-03T01:00:00Z", ...over,
  };
}

/** A wide desktop window: jsdom's own is 1024 pixels wide, where the docked mail and calendar cover the page. Undone by vi.unstubAllGlobals. */
export function wideScreen() {
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
}

/** The browser's microphone permission for this site, which the person can change while the page is open. */
export function fakeMicPermission(state: PermissionState) {
  const status = Object.assign(new EventTarget(), { state });
  const query = vi.fn().mockResolvedValue(status);
  Object.defineProperty(navigator, "permissions", { configurable: true, value: { query } });
  return {
    /** Asked by the page. */
    query,
    /** The person changes it (in the address bar's site settings). */
    set(next: PermissionState) { status.state = next; status.dispatchEvent(new Event("change")); },
  };
}

/**
 * Notes and activity laid out as the browser would (jsdom lays nothing out): its reader beside the list, or under
 * it (stacked) when the section is narrow, as on a phone or beside a docked pane.
 */
export function layOutActivity(stacked: boolean) {
  const box = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
  return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.classList.contains("activity-list")) return box(0, 0, stacked ? 720 : 368, 600);
    if (this.classList.contains("activity-reader-wrap")) return stacked ? box(0, 614, 720, 400) : box(382, 0, 338, 400);
    return box(0, 0, 0, 0);
  });
}

/** Each button sits in the message's Formatting toolbar, left of its Insert field (Attach file, Attach JD: 1.111.1). */
export function expectLeftOfInsertField(...buttons: HTMLElement[]) {
  for (const button of buttons) {
    const toolbar = button.closest("[role=toolbar]");
    expect(toolbar?.getAttribute("aria-label"), `${button.textContent} in the message's toolbar`).toBe("Formatting");
    const field = toolbar?.querySelector("select[aria-label='Insert field']");
    expect(field && button.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING, `${button.textContent} left of Insert field`).toBeTruthy();
  }
}

/** Cancel in the system's file picker, for each file input there: a cancel that bubbles, as browsers send it. */
export function leaveFilePicker(within: HTMLElement) {
  const inputs = within.querySelectorAll('input[type="file"]');
  expect(inputs.length, "it takes files").toBeGreaterThan(0);
  for (const input of inputs) fireEvent(input, new Event("cancel", { bubbles: true }));
}
/** Escape in a dialog, as browsers tell it: its own cancel, which does not bubble. */
export const pressEscape = (dialog: HTMLElement) => fireEvent(dialog, new Event("cancel", { cancelable: true }));
