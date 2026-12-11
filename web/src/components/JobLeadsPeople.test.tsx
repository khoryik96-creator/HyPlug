import { cleanup, fireEvent, screen, within } from "@testing-library/react";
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
  companyLinkedinUrl: null, title: "Talent Acquisition Lead", location: "Petaling Jaya", url: null, postedAt: null,
  firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-12-10T00:00:00Z", closedAt: null, status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [],
};
const other: Schemas["JobLead"] = { ...lead, id: "lead_1", title: "Accountant" };
const people: Schemas["LeadPeopleList"] = { items: [
  { leadId: "lead_2", finding: false, foundAt: "2026-12-10T00:00:00Z", people: [
    { candidateId: "cand_1", name: "Aina Rahman", currentTitle: "Senior Recruiter",
      why: { score: 0.82, strength: "strong", title: "Senior Recruiter", titleWhen: "now", words: [] } },
    { candidateId: "cand_2", name: "Fiona Lee", currentTitle: null, snippet: "[[Interviews]] and offers for our engineering teams." },
  ] },
  { leadId: "lead_1", finding: true, people: [] },
] };

function mockApi(withPeople = people) {
  vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/job-leads"
    ? ok({ items: [lead, other], nextCursor: null })
    : ok({ ...lead, ad: null })) as never);
  return vi.spyOn(api, "POST").mockImplementation((path: string) => Promise.resolve(path === "/v1/job-leads/people" ? ok(withPeople) : ok({})) as never);
}

describe("your candidates on every lead (1.171.0)", () => {
  it("counts them on the lead's row, and its panel names them with why", async () => {
    const post = mockApi();
    renderWithClient(<JobLeads permissions={["leads:read", "candidates:read"]} titleId="t" />);
    const tag = await screen.findByRole("button", { name: "2 people for Talent Acquisition Lead: Aina Rahman, Fiona Lee" });
    expect(post).toHaveBeenCalledWith("/v1/job-leads/people", { body: { leadIds: ["lead_2", "lead_1"] } });
    const quiet = screen.getByRole("button", { name: "Accountant" }).closest("tr") as HTMLElement;
    expect(quiet.querySelector(".lead-people-tag"), "none found yet: nothing shown").toBeNull();

    fireEvent.click(tag);
    const panel = await screen.findByRole("complementary", { name: "Lead: Talent Acquisition Lead at Maju Foods" });
    const list = await within(panel).findByRole("region", { name: "Your candidates for this ad" });
    expect(within(list).getByRole("link", { name: "Aina Rahman" }).getAttribute("href")).toBe("#/candidates/cand_1");
    expect(within(list).getByText("Strong match")).toBeTruthy();
    expect(within(list).getByText("Interviews").tagName).toBe("MARK");
  });

  it("is not asked for by those who may not read candidates", async () => {
    const post = mockApi();
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    await screen.findByRole("button", { name: "Talent Acquisition Lead" });
    expect(post).not.toHaveBeenCalledWith("/v1/job-leads/people", expect.anything());
    expect(document.querySelector(".lead-people-tag")).toBeNull();
  });

  it("says when it is still looking, and when nobody fits", async () => {
    mockApi({ items: [{ leadId: "lead_2", finding: true, people: [] }, { leadId: "lead_1", finding: false, people: [] }] });
    renderWithClient(<JobLeads permissions={["leads:read", "candidates:read"]} titleId="t" />);
    fireEvent.click(await screen.findByRole("button", { name: "Talent Acquisition Lead" }));
    expect(await screen.findByText("Looking through your candidates…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accountant" }));
    expect(await screen.findByText("None of your candidates fit this ad yet.")).toBeTruthy();
  });
});
