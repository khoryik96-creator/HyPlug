import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company } from "../api/client";
import { ok, RECRUITER, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CompanyDetail } from "./CompanyDetail";
import { CompanyList } from "./CompanyList";
import { clearFill, offerFill } from "../components/bola/bolaFill";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearFill(company.id);
  sessionStorage.clear();
  window.location.hash = "";
});

const company: Company = {
  ownerId: null, ownerName: null,
  id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, name: "Grab", type: "prospect", category: "vip_client", linkedinUrl: "https://www.linkedin.com/company/grab",
  website: "https://grab.com", industry: "Technology", size: "large", phone: null, address: "1 Fusionopolis\nSingapore",
  city: "Singapore", country: "SG", registrationNumber: "201221800W", about: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const answers: Record<string, unknown> = {
  "/v1/companies/{companyId}": company,
  "/v1/companies/{companyId}/autofill": { status: "idle", checkedAt: null, error: null, suggestions: [] },
  "/v1/companies/{companyId}/benefits": { grades: [], benefits: [], preOffer: [], version: 0, updatedAt: null },
  "/v1/settings/fields": testFieldSettings(),
  "/v1/companies/{companyId}/terms": {
    tiers: [
      { salaryFrom: null, salaryBelow: "120000", feePercent: "18", guaranteeDays: 60, paymentTermsDays: 14, remarks: null },
      { salaryFrom: "120000", salaryBelow: null, feePercent: "25", guaranteeDays: 90, paymentTermsDays: 30, remarks: null },
    ],
    salaryCurrency: "MYR", signedOn: null, notes: null, version: 1, updatedAt: null,
  },
};

describe("company pages", () => {
  it("opens on the section last open on it, unless the address names one (1.204.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    const selected = () => screen.getByRole("tab", { selected: true }).textContent;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Terms & benefits" }));
    cleanup();
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    await screen.findByRole("tab", { name: "Terms & benefits" });
    expect(selected(), "back on the section left open").toBe("Terms & benefits");
    cleanup();
    window.location.hash = `#/companies/${company.id}?tab=activity`;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    await screen.findByRole("tab", { name: "Terms & benefits" });
    expect(selected(), "the address wins").toBe("Activity");
    cleanup();
    window.location.hash = "";
    renderWithClient(<CompanyDetail id="comp_01jbz6w0m0k8q9x2r3s4t5other" permissions={RECRUITER} />);
    await screen.findByRole("tab", { name: "Terms & benefits" });
    expect(selected(), "another company: its own").toBe("Details");
  });

  it("opens Terms & benefits for Bola's link, with the page open already too (1.299.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    const selected = () => screen.getByRole("tab", { selected: true }).textContent;
    const link = `#/companies/${company.id}?tab=terms`;
    window.location.hash = link;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    await screen.findByRole("tab", { name: "Terms & benefits" });
    expect(selected()).toBe("Terms & benefits");
    fireEvent.click(screen.getByRole("tab", { name: "Details" }));
    expect(selected()).toBe("Details");
    act(() => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(selected()).toBe("Terms & benefits");
  });

  it("opens the contacts, or a new job, that the companies list's row asked for (1.287.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    window.location.hash = `#/companies/${company.id}?tab=contacts`;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    expect((await screen.findByRole("tab", { selected: true })).textContent).toMatch(/^Contacts/);
    cleanup();
    window.location.hash = `#/companies/${company.id}?tab=jobs&add=job`;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("jobs:read", "jobs:create")} />);
    expect(await screen.findByLabelText(/^Job title/)).toBeTruthy();
    expect(window.location.hash, "a reload does not open it again").toBe(`#/companies/${company.id}?tab=jobs`);
    cleanup();
    window.location.hash = `#/companies/${company.id}?tab=jobs&add=job`;
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("jobs:read")} />);
    expect((await screen.findByRole("tab", { selected: true })).textContent).toMatch(/^Jobs/);
    expect(screen.queryByLabelText(/^Job title/), "for who may add one").toBeNull();
  });

  it("opens Terms & benefits when Bola hands over the benefits it read (1.249.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={[...RECRUITER, "companies:update"]} />);
    await screen.findByRole("tab", { name: "Details", selected: true });
    act(() => {
      offerFill({ id: "brd_1", companyId: company.id, status: "done", source: "text", fileName: null, error: null, items: 5, found: 1,
        createdAt: "2026-12-21T00:00:00Z", grades: [], notPlaced: [], checkThese: [], benefits: [{ key: "annual_leave", value: "18 days" }], preOffer: [] });
    });
    expect(await screen.findByRole("tab", { name: "Terms & benefits", selected: true })).toBeTruthy();
    expect(await screen.findByRole("form", { name: "Benefits form" })).toBeTruthy();
  });

  it("offers to save the LinkedIn page from Find HR only while the company is not being edited (1.240.0)", async () => {
    const noPage: Record<string, unknown> = { ...answers, "/v1/companies/{companyId}": { ...company, linkedinUrl: null } };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(noPage[path] ?? { items: [], nextCursor: null, scan: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Find HR" }));
    expect(await screen.findByRole("form", { name: "Its LinkedIn page" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit company" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Find HR" })); // back to Find HR, the edit form open on Details
    expect(screen.getByRole("tab", { name: "Find HR", selected: true })).toBeTruthy();
    // Saved here, it would change the company under the open form, whose Save would then fail.
    expect(screen.queryByRole("form", { name: "Its LinkedIn page" })).toBeNull();
    expect(screen.getByText(/Save its LinkedIn page \(linkedin\.com\/company\/…\) to search: here, or with Edit company/)).toBeTruthy();
  });

  it("says a company was made by the JobAdder import", async () => {
    const imported: Record<string, unknown> = { ...answers, "/v1/companies/{companyId}": { ...company, importedFrom: "jobadder" } };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(imported[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    expect((await screen.findByText("From JobAdder")).getAttribute("title")).toBe("Made by the JobAdder import");
  });

  it("shows a company in words, with an edit button for those who may edit", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
    expect((await screen.findByRole("heading", { name: /^Grab\b/ })).textContent).toBe("Grab [SG]"); // its country after its name
    const card = screen.getByRole("region", { name: "Company" });
    expect(within(card).getByText("Prospect · Technology")).toBeTruthy();
    expect(within(card).getByText("Singapore, Singapore (SG)")).toBeTruthy();
    expect(within(card).getAllByText("VIP client").length, "its category, on the card and down its edge").toBeGreaterThanOrEqual(2);
    expect(await within(card).findByText("18–25%")).toBeTruthy();
    expect(within(card).getByText("by salary band")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "VIP client" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(card).queryByRole("link", { name: "Edit categories" }), "Settings › Dropdowns needs settings:manage").toBeNull();
    expect(screen.getAllByText("201–1,000 people").length).toBeGreaterThan(0);
    expect(within(card).getByRole("link", { name: "company/grab" }).getAttribute("href")).toBe("https://www.linkedin.com/company/grab");
    // An icon in the page's toolbar, as on a candidate's page.
    const edit = within(screen.getByRole("toolbar", { name: "Company actions" })).getByRole("button", { name: "Edit company" });
    expect(edit.textContent).toBe("");
    expect(edit.getAttribute("data-tip")).toBe("Edit company");
    expect(within(card).queryByRole("link", { name: "Change the categories" }), "Settings needs settings:manage").toBeNull();

    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...company, category: "signed_client", version: 2 }));
    fireEvent.click(within(card).getByRole("button", { name: "Signed client" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, category: "signed_client" });
    expect(await screen.findByRole("button", { name: "Fill in from website" })).toBeTruthy();
  });

  it("reads the company again while the AI picks its industry, and shows the industry once picked", async () => {
    let current: Company = { ...company, industry: null, industryPending: true, version: 1 };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}"
      ? current : answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    expect(await screen.findByText("The AI is picking the industry…")).toBeTruthy();
    current = { ...company, industry: "Technology", industryPending: false, version: 2 };
    await waitFor(() => { expect(screen.queryByText("The AI is picking the industry…")).toBeNull(); }, { timeout: 5000 });
    expect(screen.getAllByText(/Technology/).length).toBeGreaterThan(0);
  });

  it("waits with editing while the AI picks the industry, which it saves (1.176.1)", async () => {
    let current: Company = { ...company, industry: null, industryPending: true, version: 1 };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}"
      ? current : answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
    expect((await screen.findByText(/The AI is picking this company.s industry/)).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Edit company" }).hasAttribute("disabled"), "no edit to be refused as stale").toBe(true);
    current = { ...company, industry: "Technology", industryPending: false, version: 2 };
    await waitFor(() => { expect(screen.getByRole("button", { name: "Edit company" }).hasAttribute("disabled")).toBe(false); }, { timeout: 5000 });
    expect(screen.queryByText(/The AI is picking this company.s industry/)).toBeNull();
  });

  it("lets them edit a company anyway while the industry is picked (1.176.2)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}"
      ? { ...company, industryPending: true } : answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit anyway" }));
    expect(screen.getByRole("button", { name: "Edit company" }).hasAttribute("disabled")).toBe(false);
  });

  it("lays its sections out as tabs, like a candidate's, and shows its billing to those who see fees", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}/billing"
      ? { year: 2026, thisYear: [{ currency: "MYR", total: "20000.00", notInvoiced: "20000.00", invoiced: "0.00", paid: "0.00" }],
        allTime: [{ currency: "MYR", total: "30000.00", notInvoiced: "30000.00", invoiced: "0.00", paid: "0.00" }] }
      : answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("placements:read", "placements.fees:read")} />);
    await screen.findByRole("heading", { name: /^Grab\b/ });
    const card = screen.getByRole("region", { name: "Company" });
    expect(await within(card).findByText("RM 20,000")).toBeTruthy();
    expect(within(card).getByText("Billing 2026"), "the agency's year, from the server").toBeTruthy();
    expect(within(card).getByText("RM 30,000 all time")).toBeTruthy();

    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Details", "Terms & benefits", "Jobs", "Contacts", "Find HR", "Activity"]);
    expect(screen.queryByRole("region", { name: "Contacts" }), "a tab loads when opened").toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Contacts" }));
    expect(await screen.findByRole("region", { name: "Contacts" })).toBeTruthy();
  });

  it("shows Add a note open on Activity, never folded (1.175.3)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null, hiddenSensitive: 0 }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("notes:create")} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    const form = await screen.findByRole("form", { name: "Add a note" });
    expect(form.closest("details"), "not behind a fold").toBeNull();
    expect(within(form).getByRole("textbox", { name: "Note" })).toBeTruthy();
  });

  it("keeps the card read-only while the edit form is open", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
    await screen.findByRole("group", { name: "Category" });
    fireEvent.click(screen.getByRole("button", { name: "Edit company" }));
    expect(screen.queryByRole("group", { name: "Category" }), "a category click would make the form's save stale").toBeNull();
  });

  it("leaves the billing out for those who may not see fees", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER} />);
    await screen.findByRole("heading", { name: /^Grab\b/ });
    expect(screen.queryByText(/^Billing/)).toBeNull();
    expect(get.mock.calls.some((call) => (call as unknown[])[0] === "/v1/companies/{companyId}/billing")).toBe(false);
  });

  it("shows the category pills only to those given companies.category:update", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={["companies:read", "companies:update"]} />);
    await screen.findByRole("button", { name: "Edit company" });
    expect(screen.queryByRole("group", { name: "Category" })).toBeNull();
  });

  it("offers Edit categories, to Settings, to those who may change the list", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update", "settings:manage")} />);
    const edit = await screen.findByRole("link", { name: "Edit categories" });
    expect(edit.getAttribute("href")).toBe("#/settings/lists#company-categories");
  });

  it("gives viewers no edit or add buttons", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(answers[path] ?? { items: [], nextCursor: null }))) as never);
    renderWithClient(<CompanyDetail id={company.id} permissions={["companies:read"]} />);
    await screen.findByRole("heading", { name: /^Grab\b/ });
    expect(screen.queryByRole("button", { name: "Edit company" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Category" }), "changing the category is an edit").toBeNull();
    expect(screen.queryByRole("region", { name: "From the website" })).toBeNull();
    cleanup();

    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : { items: [company], nextCursor: null }))) as never);
    renderWithClient(<CompanyList canCreate={false} />);
    await screen.findByRole("link", { name: "Grab" });
    expect(screen.queryByRole("button", { name: "Add company" })).toBeNull();
  });
});
