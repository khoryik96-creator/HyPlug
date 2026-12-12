import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import * as companion from "../companion";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { Leads } from "./Leads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "#/leads");
});

const lead: Schemas["JobLead"] = {
  id: "lead_1", version: 1, sourceId: "lsrc_1", sourceKind: "careers_page", companyName: "Contoh Berhad", companyId: null, companyLinkedinUrl: null,
  title: "Account Executive", location: "Kuala Lumpur, MY", url: "https://contoh.com.my/careers", postedAt: "2026-10-05T00:00:00Z",
  firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-11-03T00:00:00Z", closedAt: null, status: "new", notes: null,
  origin: "feed", portal: "company_site", followUpOn: null, favorite: false, foundFor: [],
};
const source: Schemas["LeadSource"] = {
  id: "lsrc_1", version: 1, kind: "careers_page", identifier: "https://contoh.com.my/careers", name: "Contoh Berhad", companyId: null,
  active: true, openLeads: 1, lastCheckedAt: "2026-11-03T00:00:00Z", lastError: "the site answered HTTP 503", nextCheckAt: "2099-01-01T00:00:00Z", createdAt: "2026-11-01T00:00:00Z",
};
const reads = () =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-leads/{jobLeadId}" ? { ...lead, ad: null } : { items: path === "/v1/lead-sources" ? [source] : [lead], nextCursor: null },
  ))) as never);

const manage = ["leads:read", "leads:manage"] as const;

describe("leads", () => {
  it("lists leads and, on their tab, sources with why a check failed", async () => {
    reads();
    renderWithClient(<Leads permissions={[...manage]} />);
    expect(await screen.findByRole("button", { name: "Account Executive" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the ad: Account Executive" }).getAttribute("href")).toBe("https://contoh.com.my/careers");
    expect(screen.getByRole("row", { name: /Contoh Berhad/ }).textContent, "the site the ad is on, beside its link").toContain("Careers page");
    expect(screen.getByRole("tab", { name: "Job leads" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("region", { name: "Sources" }), "the sources are on their own tab").toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Sources" }));
    expect(await screen.findByText("Last check: the site answered HTTP 503")).toBeTruthy();
    expect(window.location.hash, "the tab is kept in the address").toBe("#/leads/sources");
    const tools = screen.getByRole("toolbar", { name: "Contoh Berhad: actions" });
    expect(within(tools).getAllByRole("button").map((b) => b.getAttribute("aria-label")), "icons named after the source, no words")
      .toEqual(["Check Contoh Berhad now", "Turn off Contoh Berhad", "Remove Contoh Berhad"]);
  });

  it("follows the address: the top bar's Leads (#/leads) opens Job leads from the Sources tab", async () => {
    reads();
    window.history.replaceState(null, "", "#/leads/sources");
    renderWithClient(<Leads permissions={[...manage]} />);
    expect(await screen.findByText("Last check: the site answered HTTP 503")).toBeTruthy();
    window.history.replaceState(null, "", "#/leads");
    fireEvent(window, new HashChangeEvent("hashchange"));
    await waitFor(() => { expect(screen.getByRole("tab", { name: "Job leads" }).getAttribute("aria-selected")).toBe("true"); });
    expect(await screen.findByRole("button", { name: "Account Executive" })).toBeTruthy();
  });

  it("has Today, the morning inbox, with Lead finder in it only for those who may read candidates and their CVs (1.179.0)", async () => {
    const inbox: Schemas["LeadInbox"] = { day: "2026-12-12", items: [], more: 0, atLeast: false,
      morning: { enabled: false, region: "Malaysia", state: "off", titles: [], found: 0, added: 0, note: null } };
    const getInbox = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/job-leads/inbox" ? inbox
      : { items: [lead], nextCursor: null }))) as never);
    getInbox();
    window.history.replaceState(null, "", "#/leads/today");
    renderWithClient(<Leads permissions={[...manage]} />);
    expect(screen.getByRole("tab", { name: "Today" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText("12 Dec 2026")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Lead finder" }), "Lead finder is no tab of its own").toBeNull();
    expect(screen.queryByRole("button", { name: /Find leads for one candidate/ })).toBeNull();
    cleanup();
    getInbox();
    window.history.replaceState(null, "", "#/leads/finder?candidate=cand_1");
    renderWithClient(<Leads permissions={[...manage, "candidates:read", "documents:read"]} />);
    expect(screen.getByRole("tab", { name: "Today" }).getAttribute("aria-selected"), "a candidate's Find leads opens Today").toBe("true");
    const finder = await screen.findByRole("button", { name: /Find leads for one candidate/ });
    expect(finder.getAttribute("aria-expanded"), "with Lead finder open").toBe("true");
    expect(screen.getByRole("form", { name: "Find leads for a candidate" })).toBeTruthy();
  });

  it("shows whom a lead was found for in the lead, not in the list (1.164.0)", async () => {
    const found = { ...lead, foundFor: [{ candidateId: "cand_1", name: "Aina Rahman" }, { candidateId: "cand_2", name: "Daniel Lim" }] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/job-leads/{jobLeadId}" ? { ...found, ad: null }
      : { items: path === "/v1/lead-sources" ? [source] : [found], nextCursor: null }))) as never);
    renderWithClient(<Leads permissions={[...manage]} />);
    const row = await screen.findByRole("row", { name: /Contoh Berhad/ });
    expect(within(row).queryByText("Found for"), "the list stays to the ad and the company").toBeNull();
    expect(within(row).queryByRole("link", { name: "Aina Rahman" })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Account Executive" }));
    const detail = await screen.findByRole("complementary", { name: "Lead: Account Executive at Contoh Berhad" });
    expect(within(detail).getByText("Found for")).toBeTruthy();
    expect(within(detail).getByRole("link", { name: "Aina Rahman" }).getAttribute("href")).toBe("#/candidates/cand_1");
    expect(within(detail).getByRole("link", { name: "Daniel Lim" }).getAttribute("href")).toBe("#/candidates/cand_2");
  });

  it("never makes a link of an address that is not a web address", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok({ items: path === "/v1/lead-sources" ? [source] : [{ ...lead, url: "javascript:alert(1)" }] }))) as never);
    renderWithClient(<Leads permissions={[...manage]} />);
    expect(await screen.findByText("Account Executive")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Open the ad/ })).toBeNull();
  });

  it("changes a lead's status", async () => {
    reads();
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, status: "contacted" }));
    renderWithClient(<Leads permissions={[...manage]} />);
    fireEvent.change(await screen.findByLabelText("Status of Account Executive at Contoh Berhad"), { target: { value: "contacted" } });
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, status: "contacted" });
  });

  it("adds a job board source", async () => {
    reads();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(source));
    renderWithClient(<Leads permissions={[...manage]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Sources" }));
    const form = await screen.findByRole("form", { name: "New source" });
    fireEvent.change(within(form).getByLabelText("Board"), { target: { value: "acme" } });
    fireEvent.change(within(form).getByLabelText("Company name"), { target: { value: "Acme" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add source" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ kind: "greenhouse", identifier: "acme", name: "Acme" });
  });

  it("reading only: no changes offered", async () => {
    reads();
    renderWithClient(<Leads permissions={["leads:read"]} />);
    expect(await screen.findByText("Account Executive")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "New source" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
  });

  it("saves an ad found elsewhere from the + Save a lead button", async () => {
    reads();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(lead));
    renderWithClient(<Leads permissions={[...manage]} />);
    expect(screen.queryByRole("form", { name: "Save an ad" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "+ Save a lead" }));
    const form = screen.getByRole("form", { name: "Save an ad" });
    fireEvent.change(within(form).getByLabelText("Company"), { target: { value: "Contoh Berhad" } });
    fireEvent.change(within(form).getByLabelText("Job"), { target: { value: "Account Executive" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save lead" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Save an ad" })).toBeNull(); });
    expect(await screen.findByRole("complementary", { name: "Lead: Account Executive at Contoh Berhad" }), "the saved lead opens").toBeTruthy();
    cleanup();
    reads();
    renderWithClient(<Leads permissions={["leads:read"]} />);
    expect(screen.queryByRole("button", { name: "+ Save a lead" })).toBeNull();
  });

  it("opens Find HR for a lead in a panel beside the list, one lead at a time", async () => {
    const other = { ...lead, id: "lead_2", companyName: "Nusantara Logistik Sdn Bhd", title: "HR Executive" };
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok({ items: path === "/v1/job-leads" ? [lead, other] : [] }))) as never);
    renderWithClient(<Leads permissions={[...manage, "companies:read", "companies:create", "contacts:read"]} />);
    const find = await screen.findByRole("button", { name: "Find HR for Contoh Berhad" });
    expect(find.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(find);
    const first = screen.getByRole("complementary", { name: "Find HR for Contoh Berhad" });
    expect(within(first).getByRole("heading", { name: "1 · Which company is it?" })).toBeTruthy();
    expect(find.getAttribute("aria-pressed")).toBe("true");
    expect(find.closest("tr")?.className).toBe("lead-open");
    // Another lead's button switches the panel to it.
    fireEvent.click(screen.getByRole("button", { name: "Find HR for Nusantara Logistik Sdn Bhd" }));
    expect(screen.getByRole("complementary", { name: "Find HR for Nusantara Logistik Sdn Bhd" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Find HR for Contoh Berhad" })).toBeNull();
    expect(find.getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("complementary"), "Escape outside the panel is not the panel's").toBeTruthy();
    const panel = screen.getByRole("complementary", { name: "Find HR for Nusantara Logistik Sdn Bhd" });
    expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Find HR · Nusantara Logistik Sdn Bhd" }));
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.getByRole("region", { name: "Hiring leads" })).toBeTruthy();
    // Back where it was opened from.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Find HR for Nusantara Logistik Sdn Bhd" }));
  });

  it("links from the panel with the lead's newest version, even once a filter hides it", async () => {
    let contacted = false;
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok({ items:
      path === "/v1/job-leads" ? (contacted ? [] : [lead])
        : path === "/v1/companies/named-like" ? [{ id: "comp_1", name: "Contoh Berhad", city: null, website: null, linkedinUrl: null, industry: null, sameName: true }] : [],
    }))) as never);
    const patch = vi.spyOn(api, "PATCH").mockImplementation(((_: string, init: { body: { status?: string } }) => {
      if (init.body.status) {
        contacted = true;
        return Promise.resolve(ok({ ...lead, version: 2, status: "contacted" }));
      }
      return Promise.resolve(ok({ ...lead, version: 3, status: "contacted", companyId: "comp_1" }));
    }) as never);
    renderWithClient(<Leads permissions={[...manage, "companies:read", "contacts:read"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR for Contoh Berhad" }));
    // Its status changed in its row: the list (new leads only, say) no longer has it.
    fireEvent.change(screen.getByLabelText("Status of Account Executive at Contoh Berhad"), { target: { value: "contacted" } });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Find HR for Contoh Berhad" })).toBeNull(); });
    const panel = screen.getByRole("complementary", { name: "Find HR for Contoh Berhad" });
    fireEvent.click(await within(panel).findByRole("button", { name: "This one: Contoh Berhad" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 1)).toEqual({ version: 2, companyId: "comp_1" });
  });

  it("reads the lead again when a link fails, so trying again sends its current version even where the filter hides it", async () => {
    let changed = false;
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/job-leads/{jobLeadId}" ? { ...lead, version: 2, status: "contacted" }
        : { items: path === "/v1/job-leads" ? (changed ? [] : [lead])
          : path === "/v1/companies/named-like" ? [{ id: "comp_1", name: "Contoh Berhad", city: null, website: null, linkedinUrl: null, industry: null, sameName: true }] : [] },
    ))) as never);
    // Someone else marked it contacted (the list shows new leads only, say): the first link is refused.
    const patch = vi.spyOn(api, "PATCH")
      .mockImplementationOnce((() => { changed = true; return Promise.resolve(failure("CONFLICT_STALE_VERSION", "This lead was changed by someone else. Reload it and try again.", undefined, 409)); }) as never)
      .mockResolvedValueOnce(ok({ ...lead, version: 3, status: "contacted", companyId: "comp_1" }));
    renderWithClient(<Leads permissions={[...manage, "companies:read", "contacts:read"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR for Contoh Berhad" }));
    const panel = screen.getByRole("complementary", { name: "Find HR for Contoh Berhad" });
    fireEvent.click(await within(panel).findByRole("button", { name: "This one: Contoh Berhad" }));
    expect(await within(panel).findByText(/changed by someone else/)).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Find HR for Contoh Berhad" })).toBeNull(); });
    expect(get).toHaveBeenCalledWith("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: "lead_1" } } });
    fireEvent.click(within(panel).getByRole("button", { name: "This one: Contoh Berhad" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 0)).toEqual({ version: 1, companyId: "comp_1" });
    expect(sentBody(patch, 1)).toEqual({ version: 2, companyId: "comp_1" });
  });

  it("puts the focus on the list's title when the panel closes and a filter hides its lead's row", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    let contacted = false;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok({ items: path === "/v1/job-leads" && !contacted ? [lead] : [] }))) as never);
    vi.spyOn(api, "PATCH").mockImplementation((() => { contacted = true; return Promise.resolve(ok({ ...lead, version: 2, status: "contacted" })); }) as never);
    renderWithClient(<Leads permissions={[...manage, "companies:read", "contacts:read"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Find HR for Contoh Berhad" }));
    fireEvent.change(screen.getByLabelText("Status of Account Executive at Contoh Berhad"), { target: { value: "contacted" } });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Find HR for Contoh Berhad" })).toBeNull(); });
    fireEvent.click(within(screen.getByRole("complementary", { name: "Find HR for Contoh Berhad" })).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Leads" }));
  });

  it("offers Find HR only to those who may read companies and contacts", async () => {
    reads();
    renderWithClient(<Leads permissions={[...manage, "companies:read"]} />);
    expect(await screen.findByText("Account Executive")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Find HR/ })).toBeNull();
    cleanup();
    reads();
    renderWithClient(<Leads permissions={[...manage, "contacts:read"]} />);
    expect(await screen.findByText("Account Executive")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Find HR/ })).toBeNull();
  });
});
