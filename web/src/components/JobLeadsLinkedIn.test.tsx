import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { fakeCompanion, ok, renderWithClient, sentBody } from "../test-utils";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const lead: Schemas["JobLead"] = {
  id: "lead_7", version: 1, sourceId: null, sourceKind: null, origin: "linkedin", portal: "linkedin", companyName: "Sinar Retail Sdn Bhd", companyId: null, companyLinkedinUrl: null,
  title: "Finance Manager", location: "Kuala Lumpur", url: "https://www.linkedin.com/jobs/view/4100000003/", postedAt: null,
  firstSeenAt: "2026-12-08T00:00:00Z", lastSeenAt: "2026-12-08T00:00:00Z", closedAt: null, status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [],
};

function reads(items: Schemas["JobLead"][] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-leads/{jobLeadId}" ? lead : { items, nextCursor: null },
  ))) as never);
}

describe("job leads from LinkedIn", () => {
  it("asks for the leads from the LinkedIn companion with the words typed, and says how to bring some in when there are none", async () => {
    const get = reads();
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
    fireEvent.click(within(screen.getByRole("group", { name: "Site" })).getByRole("button", { name: "LinkedIn" }));
    expect(await screen.findByText(/No leads from LinkedIn yet\. Bring LinkedIn jobs in with Find new ads/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search leads"), { target: { value: "finance" } });
    expect(await screen.findByText(/No leads from LinkedIn match these words/)).toBeTruthy();
    expect(get).toHaveBeenLastCalledWith("/v1/job-leads", { params: { query: expect.objectContaining({ site: "linkedin", q: "finance" }) as unknown } });
    fireEvent.click(screen.getByRole("button", { name: "Find new ads on LinkedIn" })); // the LinkedIn pill: that site at once (1.169.0)
    const panel = screen.getByRole("region", { name: "Find on LinkedIn" });
    expect(within(panel).getByLabelText("Job keywords")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Find on LinkedIn" }), "the panel's own button only").toHaveLength(1);
  });

  it("offers Find on LinkedIn only to those who can save leads", async () => {
    reads([lead]);
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    expect(await screen.findByRole("button", { name: "Finance Manager" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Find new ads/ })).toBeNull();
  });

  it("opens the lead the companion's Open in HyPlug points to, and reads its ad from the LinkedIn tab", async () => {
    reads([]);
    const companion = fakeCompanion((action) => (action === "jobAdRead" ? { result: {
      url: "https://www.linkedin.com/jobs/view/4100000003", company: "Sinar Retail Sdn Bhd", role: "Finance Manager", location: "Kuala Lumpur",
      date_posted: "", description: "About the job\nLead the finance team of 12.",
    } } : null), "1.17.1");
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(lead));
    try {
      window.location.hash = "#/leads?lead=lead_7";
      renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" />);
      const panel = await screen.findByRole("complementary", { name: "Lead: Finance Manager at Sinar Retail Sdn Bhd" });
      fireEvent.click(await within(panel).findByRole("button", { name: "Read ad" })); // from LinkedIn, with no ad's text yet
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      expect(companion.asked[0]?.args).toEqual({ url: "https://www.linkedin.com/jobs/view/4100000003" });
      expect(sentBody(post)).toEqual({
        url: "https://www.linkedin.com/jobs/view/4100000003/", companyName: "Sinar Retail Sdn Bhd", title: "Finance Manager", adText: "About the job\nLead the finance team of 12.",
      });
    } finally {
      companion.stop();
    }
  });

  it("does not offer a lead's company jobs while a LinkedIn search is open: it would replace that search and its jobs not saved", async () => {
    const linked = { ...lead, companyId: "comp_1" };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/job-leads/{jobLeadId}" ? linked : { items: [linked], nextCursor: null },
    ))) as never);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage", "companies:read"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Finance Manager" }));
    const panel = await screen.findByRole("complementary", { name: "Lead: Finance Manager at Sinar Retail Sdn Bhd" });
    expect(within(panel).getByRole("button", { name: "Jobs at this company on LinkedIn" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Find new ads ▾" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menuitem", { name: "On LinkedIn" }), "Esc closes the menu").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Find new ads ▾" }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menuitem", { name: "On LinkedIn" }), "so does a click elsewhere").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Find new ads ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "On LinkedIn" }));
    expect(screen.getByRole("region", { name: "Find on LinkedIn" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Jobs at this company on LinkedIn" })).toBeNull();
  });
});
