import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { JobLeads } from "./JobLeads";
import { PostedDay } from "./LeadRow";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead: Schemas["JobLead"] = {
  id: "lead_2", version: 3, sourceId: null, sourceKind: null, origin: "linkedin", portal: "linkedin", companyName: "Maju Foods Bhd", companyId: null, companyLinkedinUrl: null,
  title: "HR Business Partner", location: "Petaling Jaya, Selangor", url: "https://www.linkedin.com/jobs/view/4012345678/", postedAt: "2026-12-01T00:00:00Z",
  firstSeenAt: "2026-12-02T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", closedAt: null, status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [],
};
const older: Schemas["JobLead"] = { ...lead, id: "lead_1", title: "Payroll Executive", origin: "manual", portal: "jobstreet", url: null, followUpOn: "2026-01-05", status: "follow_up" };
const ad: Schemas["JobLeadAd"] = { text: "About the role\nPartner the plant managers on hiring.", truncated: true, savedAt: "2026-12-02T03:00:00Z" };

/** GET /v1/job-leads answers with `pages` in turn (by cursor), one lead with its ad. */
function reads(pages: Record<string, Schemas["JobLeadList"]>, one: Schemas["JobLead"] = { ...lead, ad }) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params?: { query?: { cursor?: string } } }) => Promise.resolve(ok(
    path === "/v1/job-leads/{jobLeadId}" ? one : pages[init.params?.query?.cursor ?? ""] ?? { items: [], nextCursor: null },
  ))) as never);
}

const manage = ["leads:read", "leads:manage"] as const;

describe("job leads", () => {
  it("opens a lead's details beside the list: where it came from, the ad's text, and its follow-up", async () => {
    reads({ "": { items: [lead], nextCursor: null } });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, version: 4, status: "follow_up", followUpOn: "2026-12-15" }));
    renderWithClient(<JobLeads permissions={[...manage]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "HR Business Partner" }));
    const panel = screen.getByRole("complementary", { name: "Lead: HR Business Partner at Maju Foods Bhd" });
    expect(await within(panel).findByText(/Partner the plant managers/)).toBeTruthy();
    expect(within(panel).getByText(/only its first 16,000 characters are kept/)).toBeTruthy();
    expect(within(panel).getByText("LinkedIn companion")).toBeTruthy();
    expect(within(panel).getByText("LinkedIn")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Open the ad ↗" }).getAttribute("href")).toBe(lead.url);
    fireEvent.change(within(panel).getByLabelText("Status"), { target: { value: "follow_up" } });
    fireEvent.change(within(panel).getByLabelText("Follow up on"), { target: { value: "2026-12-15" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 3, status: "follow_up", followUpOn: "2026-12-15" });
    fireEvent.keyDown(within(panel).getByRole("heading", { name: "HR Business Partner" }), { key: "Escape" });
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(document.activeElement, "back to the lead it was opened from").toBe(screen.getByRole("button", { name: "HR Business Partner" }));
  });

  it("stars a lead for the user, and unstars it", async () => {
    reads({ "": { items: [lead, { ...older, favorite: true }], nextCursor: null } });
    const put = vi.spyOn(api, "PUT").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add HR Business Partner at Maju Foods Bhd to your favourites" }));
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/job-leads/{jobLeadId}/favorite", { params: { path: { jobLeadId: "lead_2" } } }); });
    fireEvent.click(screen.getByRole("button", { name: "Take Payroll Executive at Maju Foods Bhd out of your favourites" }));
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/job-leads/{jobLeadId}/favorite", { params: { path: { jobLeadId: "lead_1" } } }); });
  });

  it("filters by where leads came from and the user's favourites, and shows the next page on asking", async () => {
    const get = reads({ "": { items: [lead], nextCursor: "lead_2" }, lead_2: { items: [older], nextCursor: null } });
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("button", { name: "Payroll Executive" })).toBeTruthy();
    expect(screen.getByText("Follow up due 5 Jan 2026"), "a follow-up due shows").toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    // Saving a Lead finder result never copies a lead: no lead comes from
    // "finder", so it is no choice here ("Found for" finds those leads).
    const origins = within(screen.getByLabelText("Came from")).getAllByRole("option").map((o) => (o as HTMLOptionElement).value);
    expect(origins).toEqual(["", "feed", "manual", "linkedin", "web"]);
    fireEvent.change(screen.getByLabelText("Came from"), { target: { value: "linkedin" } });
    fireEvent.click(screen.getByRole("button", { name: "★ My favourites" }));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith("/v1/job-leads", { params: { query: expect.objectContaining({ origin: "linkedin", favorites: true, limit: 100 }) as unknown } });
    });
  });

  it("lists the leads found for one candidate, for those who may see candidates", async () => {
    const aina = { id: "cand_aina", fullName: "Aina Rahman", currentTitle: "Data Engineer" };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params?: { query?: { candidateId?: string } } }) => {
      if (path === "/v1/candidates") return Promise.resolve(ok({ items: [aina], nextCursor: null }));
      const found = init.params?.query?.candidateId === aina.id;
      return Promise.resolve(ok({ items: found ? [] : [lead], nextCursor: null }));
    }) as never);
    renderWithClient(<JobLeads permissions={["leads:read", "candidates:read"]} titleId="t" />);
    fireEvent.change(await screen.findByLabelText("Found for"), { target: { value: "Aina" } });
    fireEvent.click(await screen.findByRole("button", { name: /Aina Rahman/ }));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith("/v1/job-leads", { params: { query: expect.objectContaining({ candidateId: aina.id }) as unknown } });
    });
    expect(await screen.findByText("No leads here found for Aina Rahman.")).toBeTruthy();
    cleanup();
    reads({ "": { items: [lead], nextCursor: null } });
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    expect(await screen.findByRole("button", { name: "HR Business Partner" })).toBeTruthy();
    expect(screen.queryByLabelText("Found for"), "not without candidates:read").toBeNull();
  });

  it("shows when an ad was posted, or says the day HyPlug first saw it, on the viewer's own day", async () => {
    const zone = process.env.TZ;
    process.env.TZ = "Asia/Kuala_Lumpur";
    try {
      const unposted = { ...older, postedAt: null, firstSeenAt: "2026-11-24T17:30:00Z", followUpOn: null, status: "new" as const };
      reads({ "": { items: [{ ...lead, postedAt: "2026-12-01T18:00:00Z" }, unposted], nextCursor: null } }, { ...unposted, ad: null });
      renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
      const row = (await screen.findByRole("button", { name: "Payroll Executive" })).closest("tr") as HTMLElement;
      expect(within(row).getByText("seen 25 Nov 2026"), "no posted date: when it was first seen, said so, on Malaysia's day").toBeTruthy();
      expect(within(screen.getByRole("button", { name: "HR Business Partner" }).closest("tr") as HTMLElement).getByText("2 Dec 2026")).toBeTruthy();
      fireEvent.click(within(row).getByRole("button", { name: "Payroll Executive" }));
      const panel = screen.getByRole("complementary", { name: "Lead: Payroll Executive at Maju Foods Bhd" });
      expect(within(panel).getByText("Not given")).toBeTruthy();
      expect(within(panel).getByText("25 Nov 2026"), "first seen, the same day as the list").toBeTruthy();
    } finally {
      process.env.TZ = zone;
    }
  });

  it("saves the posted day typed as the user's own day, west of UTC too", async () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      reads({ "": { items: [], nextCursor: null } });
      const post = vi.spyOn(api, "POST").mockResolvedValue(ok(lead));
      renderWithClient(<JobLeads permissions={[...manage]} titleId="t" />);
      fireEvent.click(await screen.findByRole("button", { name: "+ Save a lead" }));
      const form = screen.getByRole("form", { name: "Save an ad" });
      fireEvent.change(within(form).getByLabelText("Company"), { target: { value: "Maju Foods Bhd" } });
      fireEvent.change(within(form).getByLabelText("Job"), { target: { value: "HRBP" } });
      fireEvent.change(within(form).getByLabelText("Posted on"), { target: { value: "2026-12-09" } });
      fireEvent.click(within(form).getByRole("button", { name: "Save lead" }));
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      const { postedAt } = sentBody(post) as { postedAt: string };
      expect(postedAt, "midnight in New York").toBe("2026-12-09T05:00:00.000Z");
      render(<PostedDay lead={{ ...lead, postedAt }} />);
      expect(screen.getByText("9 Dec 2026"), "read back as the day typed").toBeTruthy();
    } finally {
      process.env.TZ = zone;
    }
  });

  it("does not save an ad twice: it offers the lead saved already", async () => {
    reads({ "": { items: [], nextCursor: null } });
    vi.spyOn(api, "POST").mockResolvedValue(failure("JOB_LEAD_EXISTS", "This ad is saved already.", { existingLeadId: "lead_2" }, 409));
    renderWithClient(<JobLeads permissions={[...manage]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Save a lead" }));
    const form = screen.getByRole("form", { name: "Save an ad" });
    fireEvent.change(within(form).getByLabelText("Company"), { target: { value: "Maju Foods Bhd" } });
    fireEvent.change(within(form).getByLabelText("Job"), { target: { value: "HRBP" } });
    fireEvent.change(within(form).getByLabelText("Ad address"), { target: { value: "https://my.linkedin.com/jobs/view/4012345678" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save lead" }));
    fireEvent.click(await within(form).findByRole("button", { name: "Open its lead" }));
    expect(await screen.findByRole("complementary", { name: "Lead: HR Business Partner at Maju Foods Bhd" })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Save an ad" })).toBeNull();
  });

  it("links each lead's company on LinkedIn, and offers to add one not in HyPlug", async () => {
    const linked = { ...older, id: "lead_3", companyName: "Contoh Berhad", companyId: "comp_1", companyLinkedinUrl: "https://www.linkedin.com/company/contoh-berhad" };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/job-leads" ? { items: [lead, linked], nextCursor: null }
      : path === "/v1/companies/named-like" ? { items: [] } : {}))) as never);
    renderWithClient(<JobLeads permissions={[...manage, "companies:read", "companies:create", "contacts:read"]} titleId="t" />);
    // Its page when HyPlug has one; a LinkedIn search for its name when not.
    expect((await screen.findByRole("link", { name: "Contoh Berhad on LinkedIn" })).getAttribute("href")).toBe("https://www.linkedin.com/company/contoh-berhad");
    const find = screen.getByRole("link", { name: "Find Maju Foods Bhd on LinkedIn" });
    expect(find.getAttribute("href")).toBe("https://www.linkedin.com/search/results/companies/?keywords=Maju%20Foods%20Bhd");
    expect(find.getAttribute("target")).toBe("_blank");
    expect(screen.queryByRole("button", { name: "Add Contoh Berhad to HyPlug" }), "in HyPlug already").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Maju Foods Bhd to HyPlug" }));
    // The company step: similar names first, then add it.
    expect(await screen.findByRole("complementary")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Find HR for Maju Foods Bhd" }).getAttribute("aria-pressed")).toBe("true");
    // Clicked again, it keeps the panel open (it opens, never closes).
    fireEvent.click(screen.getByRole("button", { name: "Add Maju Foods Bhd to HyPlug" }));
    expect(screen.getByRole("complementary")).toBeTruthy();
  });
});
