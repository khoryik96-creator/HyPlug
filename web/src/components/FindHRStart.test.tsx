import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company, type Schemas } from "../api/client";
import * as companion from "../companion";
import { ok, renderWithClient } from "../test-utils";
import { FindHR } from "./FindHR";
import { company as shared, scan as sharedScan, withDialogs } from "./findHRFixtures";

// Made-up names only.
const company = { ...shared, name: "Northwind Trading Sdn Bhd", linkedinUrl: "https://www.linkedin.com/company/northwind-trading/" } as Company;
const scan = { ...sharedScan, linkedinCompanyName: "Northwind Trading", linkedinCompanyUrl: "https://www.linkedin.com/company/northwind-trading/" };

withDialogs();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NUMBER = "/v1/companies/{companyId}/linkedin-number";
const kept = (over: Partial<Schemas["CompanyLinkedinNumber"]> = {}): Schemas["CompanyLinkedinNumber"] => ({
  companyUrl: "https://www.linkedin.com/company/northwind-trading/", linkedinCompanyId: "123", linkedinCompanyName: "Northwind Trading",
  readAt: "2026-11-01T00:00:00Z", due: false, ...over,
});

/** No search yet (or the one given): the settings and "Find HR people", and the number HyPlug keeps, if any. */
function fresh(version = "1.24.0", { number = null, last = null }: { number?: Schemas["CompanyLinkedinNumber"] | null; last?: Schemas["HrScan"] | null } = {}) {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === NUMBER ? { kept: number } : { scan: last }))) as never);
}
/** What was sent to start the search. */
const started = (put: { mock: { calls: unknown[][] } }) => put.mock.calls.filter((c) => c[0] !== NUMBER).map((c) => (c[1] as { body: Record<string, unknown> }).body);

describe("starting Find HR (1.240.0)", () => {
  it("says from the click that it is opening the company's LinkedIn page, with the seconds and a Stop, then searches", async () => {
    fresh();
    let answer: (v: unknown) => void = () => undefined;
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "companyId"
      ? new Promise((r) => { answer = r; })
      : Promise.resolve({ people: [], has_next: false }))));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...scan, status: "running", next: { query: 0, page: 1 }, people: [] }));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ ...scan, people: [] }));
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Opening Northwind Trading Sdn Bhd's LinkedIn page to search by it…");
    expect(status.textContent).toContain("0s");
    expect(screen.getByRole("button", { name: "Starting…" })).toHaveProperty("disabled", true);
    expect(call.mock.calls[0]?.[0]).toBe("companyId");
    expect(call.mock.calls[0]?.[1]).toMatchObject({ company_url: "https://www.linkedin.com/company/northwind-trading/" });
    expect(call.mock.calls[0]?.[2], "it waits 90 seconds at most, never on").toBe(90_000);
    answer({ company_id: "123", company_name: "Northwind Trading" });
    await waitFor(() => { expect(started(put)).toHaveLength(1); });
    expect(started(put)[0]?.linkedinCompanyId, "the number read from its LinkedIn page").toBe("123");
    expect(put.mock.calls[0], "kept for the whole agency first (1.254.9)").toEqual([NUMBER, { params: { path: { companyId: company.id } },
      body: { companyUrl: "https://www.linkedin.com/company/northwind-trading/", linkedinCompanyId: "123", linkedinCompanyName: "Northwind Trading" } }]);
    await screen.findByText(/Done · 3 pages read/);
    expect(screen.queryByText(/Opening Northwind Trading Sdn Bhd/)).toBeNull();
  });

  it("ends with a message when the companion does not answer, and can start again", async () => {
    fresh();
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "cancel" ? Promise.resolve(true)
      : Promise.reject(new Error("The LinkedIn companion did not answer. Check the LinkedIn tab, then try again.")))));
    const put = vi.spyOn(api, "PUT");
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    expect(await screen.findByText(/The LinkedIn companion did not answer/)).toBeTruthy();
    expect(screen.queryByText(/Opening Northwind Trading Sdn Bhd/), "no longer opening").toBeNull();
    expect(screen.getByRole("button", { name: "Find HR people" })).toHaveProperty("disabled", false);
    expect(put).not.toHaveBeenCalled();
    expect(call.mock.calls.map((c) => c[0]), "an older companion still reading is stopped, so it is not left busy").toEqual(["companyId", "cancel"]);
  });

  it("shows the search saved when Stop comes after the companion answered: paused there, to resume", async () => {
    fresh();
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => Promise.resolve(action === "companyId" ? { company_id: "123", company_name: "Northwind Trading" } : true)));
    let saved: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "PUT").mockImplementation(((path: string) => (path === NUMBER ? Promise.resolve(ok(kept())) : new Promise((r) => { saved = r; }))) as never);
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => { expect(started(vi.mocked(api.PUT))).toHaveLength(1); });
    saved(ok({ ...scan, status: "running", next: { query: 0, page: 1 }, pagesRead: 0, people: [] }));
    expect((await screen.findByRole("status")).textContent).toContain("Paused at search 1, page 1");
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });

  it("stops at Stop: the companion is told, and its late answer starts nothing", async () => {
    fresh();
    let answer: (v: unknown) => void = () => undefined;
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "companyId"
      ? new Promise((r) => { answer = r; }) : Promise.resolve(true))));
    const put = vi.spyOn(api, "PUT");
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(call.mock.calls.map((c) => c[0])).toEqual(["companyId", "cancel"]);
    expect((call.mock.calls[1]?.[1] as { operation_id: string }).operation_id).toBe((call.mock.calls[0]?.[1] as { operation_id: string }).operation_id);
    expect(screen.queryByText(/Opening Northwind Trading Sdn Bhd/)).toBeNull();
    answer({ company_id: "123", company_name: "Northwind Trading" });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Find HR people" })).toHaveProperty("disabled", false);
  });

  it("without a saved LinkedIn page says Find HR searches by it, and saves it right there", () => {
    fresh();
    renderWithClient(<FindHR company={{ ...company, linkedinUrl: null }} canCreate canUseApollo={false} canSavePage />);
    expect(screen.getByText(/searches LinkedIn by the company's own LinkedIn page, so it finds Northwind Trading Sdn Bhd's people and no one else's/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save page" })).toBeTruthy();
    cleanup();
    renderWithClient(<FindHR company={{ ...company, linkedinUrl: null }} canCreate canUseApollo={false} />);
    expect(screen.queryByRole("button", { name: "Save page" }), "only with the permission to edit companies").toBeNull();
  });

  it("asks an older companion to be updated, as it still wants LinkedIn's filter bar to name the company", async () => {
    fresh("1.23.3");
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    expect(await screen.findByText(/Update the LinkedIn companion to 1.24.0/)).toBeTruthy();
    cleanup();
    fresh("1.24.0");
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    await screen.findByRole("button", { name: "Find HR people" });
    expect(screen.queryByText(/Update the LinkedIn companion/)).toBeNull();
  });
});

// LinkedIn redrew the People page on 22 December 2026 and Find HR stopped for every company, also those read before.
describe("Find HR on a company whose LinkedIn number is kept (1.254.9)", () => {
  const nobody = { ...scan, people: [], country: "SG" as const, // not the form's own
     keywords: ["HR", "talent"], pages: 5 };

  it("searches at once: the company's page is not opened, nor said to be", async () => {
    fresh("1.24.0", { number: kept() });
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ people: [], has_next: false });
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...scan, status: "running", next: { query: 0, page: 1 }, people: [] }));
    vi.spyOn(api, "POST").mockResolvedValue(ok(scan));
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    await screen.findByText(/Done · 3 pages read/);
    expect(call.mock.calls.map((c) => c[0])).not.toContain("companyId");
    expect(started(put)).toEqual([expect.objectContaining({ linkedinCompanyId: "123", linkedinCompanyName: "Northwind Trading" })]);
    expect(put, "nothing new to keep").toHaveBeenCalledOnce();
  });

  it("nobody found with a number kept from before: offers to read the page again, and searches as before with what it says", async () => {
    fresh("1.24.0", { number: kept(), last: nobody });
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => Promise.resolve(action === "companyId"
      ? { company_id: "777", company_name: "Northwind Trading Group" } : { people: [], has_next: false })));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...nobody, linkedinCompanyId: "777", status: "running", next: { query: 0, page: 1 } }));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ ...scan, linkedinCompanyId: "777" }));
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    expect(await screen.findByText(/^Nobody found\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check the company's LinkedIn page again" }));
    await waitFor(() => { expect(started(put)).toHaveLength(1); });
    expect(call.mock.calls[0]?.[0]).toBe("companyId");
    expect(started(put)[0], "the same search, by the number read now").toMatchObject(
      { linkedinCompanyId: "777", linkedinCompanyName: "Northwind Trading Group", country: "SG", keywords: ["HR", "talent"], pages: 5 });
    await waitFor(() => { expect(screen.queryByText(/^Nobody found/)).toBeNull(); });
  });

  // Filled in from a contact's check or a client's pull: LinkedIn's name for the company was never noted.
  it("reads the page first when the number is kept without LinkedIn's name: the search and Apollo go by that name", async () => {
    fresh("1.23.3", { number: kept({ linkedinCompanyName: null }) });
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => Promise.resolve(action === "companyId"
      ? { company_id: "123", company_name: "Northwind" } : { people: [], has_next: false })));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...scan, linkedinCompanyName: "Northwind", status: "running", next: { query: 0, page: 1 }, people: [] }));
    vi.spyOn(api, "POST").mockResolvedValue(ok(scan));
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    await screen.findByText(/Done · 3 pages read/);
    expect(call.mock.calls.map((c) => c[0])).toEqual(["companyId", "peoplePage"]);
    expect(started(put)).toEqual([expect.objectContaining({ linkedinCompanyId: "123", linkedinCompanyName: "Northwind" })]);
    expect(call.mock.calls[1]?.[1]).toMatchObject({ company_name: "Northwind" });
  });

  const filter = "LinkedIn did not show the company filter as Northwind Trading. Check the company's LinkedIn page.";
  const halted = { ...nobody, status: "stopped" as const, next: { query: 0, page: 1 }, pagesRead: 0, error: filter };

  it("stopped with a number kept from before: offers to read the page again beside Resume, and searches with what it says", async () => {
    fresh("1.23.3", { number: kept() });
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { company_id?: string }) => (action === "companyId"
      ? Promise.resolve({ company_id: "777", company_name: "Northwind Trading Group" })
      : args.company_id === "777" ? Promise.resolve({ people: [], has_next: false }) : Promise.reject(new Error(filter)))));
    const put = vi.spyOn(api, "PUT").mockImplementation(((path: string, init: { body: { linkedinCompanyId: string } }) => Promise.resolve(ok(path === NUMBER ? kept()
      : { ...halted, linkedinCompanyId: init.body.linkedinCompanyId, status: "running", error: null }))) as never);
    vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { error?: string } }) => Promise.resolve(ok(init.body.error ? halted : { ...scan, linkedinCompanyId: "777" }))) as never);
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    expect(await screen.findByText(/Stopped at search 1, page 1: LinkedIn did not show the company filter/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Check the company's LinkedIn page again" }));
    await screen.findByText(/Done · 3 pages read/);
    expect(call.mock.calls.map((c) => c[0])).toEqual(["peoplePage", "companyId", "peoplePage"]);
    expect(started(put)[1], "the same search, by the number read now").toMatchObject(
      { linkedinCompanyId: "777", linkedinCompanyName: "Northwind Trading Group", country: "SG", keywords: ["HR", "talent"], pages: 5 });
    expect(screen.queryByRole("button", { name: /LinkedIn page again/ })).toBeNull();
  });

  it.each([["nobody found", nobody], ["stopped", halted]])("%s: does not offer it under an open New search, whose words it would not use", async (_, last) => {
    fresh("1.24.0", { number: kept(), last });
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    expect(await screen.findByRole("button", { name: /LinkedIn page again/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New search" }));
    expect(screen.queryByRole("button", { name: /LinkedIn page again/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("button", { name: /LinkedIn page again/ })).toBeTruthy();
  });

  it("while the page is opened again, neither Resume nor New search can be pressed", async () => {
    fresh("1.24.0", { number: kept(), last: halted });
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "companyId" ? new Promise(() => undefined) : Promise.resolve(true))));
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: /LinkedIn page again/ }));
    expect(await screen.findByText(/Opening Northwind Trading Sdn Bhd/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New search" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });

  it.each([
    ["it stopped for a sign-in", kept(), { error: "LinkedIn needs you to sign in or complete a check. The agent will stop." }],
    ["the number found people before it stopped", kept(), { people: scan.people }],
    ["the number was read for that search", kept({ readAt: "2026-11-16T23:59:50Z" }), {}],
    ["no number is kept", null, {}],
  ])("stopped, does not offer it when %s", async (_, number, over) => {
    fresh("1.24.0", { number, last: { ...halted, ...over } });
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    expect(await screen.findByRole("button", { name: "Resume" })).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 20); }); // the number kept, if asked, is known
    expect(screen.queryByRole("button", { name: /LinkedIn page again/ })).toBeNull();
    expect(screen.queryByText(/showed no one/)).toBeNull();
  });

  it.each([
    ["the number was read for that search", kept({ readAt: "2026-11-16T23:59:50Z" }), "1.24.0", true],
    ["the page was read again since, and says the same", kept({ readAt: "2026-12-01T00:00:00Z" }), "1.24.0", true],
    ["no number is kept", null, "1.24.0", true],
    ["the user may not search", kept(), "1.24.0", false],
  ])("does not offer it when %s", async (_, number, version, canCreate) => {
    fresh(version, { number, last: nobody });
    renderWithClient(<FindHR company={company} canCreate={canCreate} canUseApollo={false} />);
    expect(await screen.findByText("LinkedIn showed no one with these job titles here.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /LinkedIn page again/ })).toBeNull();
  });
});
