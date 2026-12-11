import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead: Schemas["JobLead"] = {
  id: "lead_2", version: 3, sourceId: null, sourceKind: null, origin: "linkedin", portal: "linkedin", companyName: "Maju Foods", companyId: "comp_1",
  companyLinkedinUrl: null, title: "Finance Manager", location: "Petaling Jaya", url: "https://www.linkedin.com/jobs/view/4300000001/", postedAt: "2026-10-30T00:00:00Z",
  firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-12-10T00:00:00Z", closedAt: null, status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [],
  signals: { openDays: 42, reposted: true, roles: 4, client: true },
  alsoAt: [{ leadId: "lead_3", url: "https://my.jobstreet.com/job/81300001" }],
};
const quiet: Schemas["JobLead"] = { ...lead, id: "lead_1", title: "HR Executive", signals: { openDays: 3, reposted: false, roles: 1, client: false }, alsoAt: [] };

describe("why a lead is hot (1.170.0)", () => {
  it("says the company is a client hiring several roles, the ad open a month, posted again, and where else it is", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [lead, quiet], nextCursor: null }));
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    const row = (await screen.findByRole("button", { name: "Finance Manager" })).closest("tr") as HTMLElement;
    for (const said of ["Your client", "Hiring 4 roles", "Open 42 days", "Posted again"]) expect(within(row).getByText(said)).toBeTruthy();
    expect(within(row).getByRole("link", { name: "Also on JobStreet ↗" }).getAttribute("href")).toBe("https://my.jobstreet.com/job/81300001");
    const calm = screen.getByRole("button", { name: "HR Executive" }).closest("tr") as HTMLElement;
    expect(calm.querySelector(".lead-signals"), "nothing to say: nothing shown").toBeNull();
  });
});
