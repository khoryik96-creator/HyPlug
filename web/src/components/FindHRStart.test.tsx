import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company } from "../api/client";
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

/** No search yet: the settings and "Find HR people". */
function fresh(version = "1.24.0") {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version });
  vi.spyOn(api, "GET").mockResolvedValue(ok({ scan: null }));
}

describe("starting Find HR (1.236.0)", () => {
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
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((put.mock.calls[0]?.[1] as unknown as { body: { linkedinCompanyId: string } }).body.linkedinCompanyId, "the number read from its LinkedIn page").toBe("123");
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
    vi.spyOn(api, "PUT").mockImplementation((() => new Promise((r) => { saved = r; })) as never);
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR people" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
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
