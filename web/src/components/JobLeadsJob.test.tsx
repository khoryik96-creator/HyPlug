import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Suspense, use } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { JobList } from "../pages/JobList";
import { ok, RECRUITER, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { handLead, type LeadDraft, takeLead } from "./jdHandover";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  takeLead();
  window.location.hash = "";
});

const lead: Schemas["JobLead"] = {
  id: "lead_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, sourceId: null, sourceKind: null, origin: "manual", portal: null, companyName: "Maju Foods Bhd",
  companyId: null, companyLinkedinUrl: null, title: "Finance Manager", location: "Shah Alam", url: null, postedAt: null, firstSeenAt: "2026-12-02T00:00:00Z",
  lastSeenAt: "2026-12-02T00:00:00Z", closedAt: null, status: "contacted", followUpOn: null, notes: null, favorite: false, foundFor: [], savedBy: "usr_me",
};
const ad = { text: "Lead the finance team of a food maker. ACCA.", truncated: false, savedAt: "2026-12-02T00:00:00Z" };

function reads(shown: Schemas["JobLead"]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-leads/{jobLeadId}" ? { ...shown, ad } : { items: [shown], nextCursor: null },
  ))) as never);
}

const open = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Finance Manager" }));
  return screen.getByRole("complementary", { name: "Lead: Finance Manager at Maju Foods Bhd" });
};

describe("a job made from a lead (1.188.0)", () => {
  it("opens Add job on Jobs, handing over the lead's title, company, place and ad text", async () => {
    reads(lead);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage", "jobs:create"]} titleId="t" meId="usr_me" />);
    const panel = await open();
    const create = within(panel).getByRole("button", { name: "Create job from this lead" });
    await waitFor(() => { expect(create.hasAttribute("disabled"), "once the ad's text is read").toBe(false); });
    fireEvent.click(create);
    expect(window.location.hash).toBe("#/jobs");
    expect(takeLead()).toEqual({ leadId: lead.id, title: "Finance Manager", companyId: null, companyName: "Maju Foods Bhd", location: "Shah Alam", adText: ad.text });
    cleanup();
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" meId="usr_me" />);
    expect(within(await open()).queryByRole("button", { name: "Create job from this lead" }), "not for those who may not add jobs").toBeNull();
  });

  it("shows the lead's job once there is one, and offers no second", async () => {
    reads({ ...lead, status: "client", job: { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Finance Manager (Shah Alam)" } });
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage", "jobs:create"]} titleId="t" meId="usr_me" />);
    const panel = await open();
    expect(within(panel).getByRole("link", { name: "Finance Manager (Shah Alam)" }).getAttribute("href")).toBe("#/jobs/jo_01jbz6w0m0k8q9x2r3s4t5v6w7");
    expect(within(panel).queryByRole("button", { name: "Create job from this lead" })).toBeNull();
  });

  it("fills Add job in from the lead for checking, and adds the job linked to it", async () => {
    const company = { id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", name: "Maju Foods Bhd" };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      if (path === "/v1/companies") return Promise.resolve(ok({ items: [company], nextCursor: null }));
      return Promise.resolve(ok({ items: [], nextCursor: null }));
    }) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7" }));
    const draft: LeadDraft = { leadId: lead.id, title: "Finance Manager", companyId: null, companyName: "Maju Foods Bhd", location: "Shah Alam", adText: ad.text };
    handLead(draft);
    renderWithClient(<JobList canCreate />);
    const form = await screen.findByRole("form", { name: "Add job" });
    expect(within(form).getByRole("note").textContent).toContain("From the lead Finance Manager at Maju Foods Bhd");
    expect(within(form).getByLabelText<HTMLInputElement>("Job title").value).toBe("Finance Manager");
    expect(within(form).getByLabelText<HTMLInputElement>("Location").value).toBe("Shah Alam");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Description").value).toBe(ad.text);
    await within(form).findByText("Maju Foods Bhd"); // the company on record with the lead's name
    expect(get).toHaveBeenCalledWith("/v1/companies", { params: { query: { q: "maju foods", limit: 8 } } });
    fireEvent.click(within(form).getByRole("button", { name: "Add job" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/jobs");
    expect(sentBody(post)).toMatchObject({ jobLeadId: lead.id, companyId: company.id, title: "Finance Manager", location: "Shah Alam", description: ad.text });
    await waitFor(() => { expect(window.location.hash).toBe("#/jobs/jo_01jbz6w0m0k8q9x2r3s4t5v6w7"); });
  });

  // React may start a page over before anyone has seen it: the lead was gone by then, and Jobs opened without the form.
  it("opens the form even when Jobs is drawn twice before it shows", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER))
      : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], nextCursor: null }))) as never);
    const loading = Promise.resolve();
    // Not ready at first: what was drawn beside it is thrown away and drawn again.
    const Late = () => { use(loading); return null; };
    handLead({ leadId: lead.id, title: "Finance Manager", companyId: null, companyName: "Maju Foods Bhd", location: "Shah Alam", adText: null });
    await act(async () => { renderWithClient(<Suspense fallback={null}><JobList canCreate /><Late /></Suspense>); await loading; });
    await screen.findByRole("heading", { name: "Jobs" });
    expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Finance Manager");
    expect(takeLead(), "taken once").toBeNull();
  });
});
