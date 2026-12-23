import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { ALL_COUNTRIES } from "./countries";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settings = (over: Partial<Schemas["LeadSearchSettings"]> = {}): Schemas["LeadSearchSettings"] => ({
  provider: "tavily", internet: true, monthlyCap: 200, usedThisMonth: 12, keysSupported: true, keys: [], ...over,
});
const alreadyGrab = { companyName: "Grab", url: "https://my.jobstreet.com/job/81234567", portal: "jobstreet", alreadyLead: true, leadId: "lead_9" } as const;
const result = (id: string, over: Partial<Schemas["LeadWebResult"]> = {}): Schemas["LeadWebResult"] => ({
  id, title: "Finance Manager", companyName: "Maybank", location: "Kuala Lumpur", url: "https://www.linkedin.com/jobs/view/4012345678/",
  portal: "linkedin", snippet: null, postedAt: "2026-12-07T00:00:00Z", relevance: 90, why: ["Has Finance Manager", "In Malaysia"],
  leadId: null, alreadyLead: false, saved: false, ...over,
});
const search = (over: Partial<Schemas["LeadSearch"]> = {}): Schemas["LeadSearch"] => ({
  id: "lsch_1", query: "Finance Manager", region: "Malaysia", provider: "tavily", status: "done", warnings: [], error: null,
  searchCalls: 4, found: 2, createdAt: "2026-12-09T02:00:00Z", finishedAt: "2026-12-09T02:00:09Z",
  results: [result("lwr_1"), result("lwr_2", alreadyGrab)],
  ...over,
});

/** No lead saved; the search settings and the search answer as given. */
function reads(st: Schemas["LeadSearchSettings"], found: Schemas["LeadSearch"][] = []) {
  let polled = 0;
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/lead-search/settings") return Promise.resolve(ok(st));
    if (path === "/v1/lead-searches/{leadSearchId}") return Promise.resolve(ok(found[Math.min(polled++, found.length - 1)]));
    return Promise.resolve(ok({ items: [], nextCursor: null }));
  }) as never);
}

describe("job leads: find on JobStreet", () => {
  it("says no lead matches the words typed, and offers to find them on JobStreet", async () => {
    reads(settings(), [search()]);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
    expect(await screen.findByText(/No leads saved yet\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search leads"), { target: { value: "Finance Manager" } });
    expect(await screen.findByText(/None match “Finance Manager”\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Find “Finance Manager” on JobStreet" }));
    const panel = await screen.findByRole("region", { name: "Find on JobStreet" });
    expect((await within(panel).findByLabelText<HTMLInputElement>("Job title or company")).value).toBe("Finance Manager");
    expect(await within(panel).findByText(/12 of 200 searches used this month/)).toBeTruthy();
  });

  it("offers Find on JobStreet only to those who can save leads, the empty list's link too (review of 1.164.0)", async () => {
    reads(settings(), [search()]);
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    fireEvent.change(await screen.findByLabelText("Search leads"), { target: { value: "Finance Manager" } });
    expect(await screen.findByText(/None match “Finance Manager”\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /on JobStreet/ })).toBeNull();
  });

  it("searches, follows the search until done, and saves only the ads picked", async () => {
    reads(settings(), [search({ status: "running", results: undefined }), search()]);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/lead-searches"
      ? search({ status: "queued", results: undefined })
      : search({ results: [result("lwr_1", { saved: true, leadId: "lead_10" }), result("lwr_2", alreadyGrab)] })))) as never);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Find new ads ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "On JobStreet" }));
    const panel = await screen.findByRole("region", { name: "Find on JobStreet" });
    fireEvent.change(await within(panel).findByLabelText("Job title or company"), { target: { value: "Finance Manager" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/lead-searches", { body: { query: "Finance Manager", region: "Malaysia" } }); });
    expect(await within(panel).findByText(/2 job ads for “Finance Manager” in Malaysia/, {}, { timeout: 4000 })).toBeTruthy();
    const table = within(panel).getByRole("table", { name: "Job ads found on JobStreet" });
    expect(within(table).getByText("Already a lead"), "an ad saved before is marked").toBeTruthy();
    expect(within(table).getByText("JobStreet")).toBeTruthy();
    // Each ad's company, to look up on LinkedIn (1.161.0); saving it is how its company comes into HyPlug.
    expect(within(table).getByRole("link", { name: "Find Grab on LinkedIn" }).getAttribute("href"))
      .toBe("https://www.linkedin.com/search/results/companies/?keywords=Grab");
    expect(within(table).getByText("Save it to add the company to HyPlug")).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: "Save Finance Manager at Maybank" }));
    await waitFor(() => { expect(post).toHaveBeenLastCalledWith("/v1/lead-searches/{leadSearchId}/saves", { params: { path: { leadSearchId: "lsch_1" } }, body: { resultIds: ["lwr_1"] } }); });
    expect(await within(table).findByText("✓ Saved")).toBeTruthy();
    expect(sentBody(post)).toEqual({ query: "Finance Manager", region: "Malaysia" });
  });

  it("looks in any country: JobStreet's own first, and says what it finds for the others", async () => {
    reads(settings(), [search({ region: "Saudi Arabia" })]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(search({ status: "queued", results: undefined })));
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Find new ads ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "On JobStreet" }));
    const panel = await screen.findByRole("region", { name: "Find on JobStreet" });
    const where = await within(panel).findByLabelText<HTMLSelectElement>("Where");
    expect(where.value).toBe("Malaysia");
    expect(within(within(where).getByRole("group", { name: "JobStreet's countries" })).getAllByRole("option").map((o) => o.textContent))
      .toEqual(["Malaysia", "Singapore", "Indonesia", "Philippines"]);
    const others = within(within(where).getByRole("group", { name: "All other countries" })).getAllByRole("option").map((o) => o.textContent);
    expect(others).toHaveLength(ALL_COUNTRIES.length - 4);
    expect(others).toEqual(expect.arrayContaining(["Brunei", "Saudi Arabia", "United Arab Emirates", "Qatar", "Hong Kong", "Turkey"]));
    expect(within(panel).queryByText(/JobStreet has no site for/)).toBeNull();
    fireEvent.change(where, { target: { value: "Saudi Arabia" } });
    expect(within(panel).getByText(/JobStreet has no site for Saudi Arabia: this finds the ads for work there on its Malaysia/)).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText("Job title or company"), { target: { value: "Site Engineer" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(sentBody(post)).toEqual({ query: "Site Engineer", region: "Saudi Arabia" }); });
  });

  it("says how internet search is turned on when it is off or Free", async () => {
    reads(settings({ provider: "free", internet: false }));
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage", "integrations:manage"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Find new ads ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "On JobStreet" }));
    const panel = await screen.findByRole("region", { name: "Find on JobStreet" });
    expect(await within(panel).findByText("Internet search is set to Free.")).toBeTruthy();
    expect(within(panel).getByText(/a search service/).textContent, "in plain words (garbled since 1.164.0)")
      .toBe("To find JobStreet's ads, an owner or admin chooses a search service (Tavily, Brave Search, SerpAPI or Serper, each with a free tier) "
        + "and saves your company's key in Settings › Integrations.");
    expect(within(panel).getByRole("link", { name: "Settings › Integrations" }).getAttribute("href")).toBe("#/integrations");
    expect(within(panel).queryByRole("button", { name: "Search" })).toBeNull();
  });

  it("shows a failed search and its warnings", async () => {
    reads(settings(), [search({ status: "failed", error: "Tavily refused the API key (check it in Settings › Integrations).", results: [] })]);
    vi.spyOn(api, "POST").mockResolvedValue(ok(search({ status: "queued", results: undefined })));
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Find new ads ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "On JobStreet" }));
    const panel = await screen.findByRole("region", { name: "Find on JobStreet" });
    fireEvent.change(await within(panel).findByLabelText("Job title or company"), { target: { value: "Accountant" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(await within(panel).findByText(/The search failed: Tavily refused the API key/)).toBeTruthy();
  });
});
