import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, fakeCompanion, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import type { JobRow } from "./linkedin/linkedinJobSearch";
import { LeadClients } from "./LeadClients";

let stopCompanion: () => void = () => undefined;
afterEach(() => {
  stopCompanion();
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const company = (id: string, name: string, category: string, linkedinUrl: string | null): Schemas["CompanySummary"] => ({
  id, name, type: "client", category, industry: null, city: null, country: null, website: null, linkedinUrl,
  updatedAt: "2026-12-01T00:00:00Z", touchedAt: "2026-12-01T00:00:00Z", ownerId: null, ownerName: null,
});
// Saved untidily, as people paste it: the companion is sent its page as it opens it (1.178.1).
const maju = company("comp_01jbz6w0m0k8q9x2r3s4t5v6c1", "Maju Foods Bhd", "signed_client", "my.linkedin.com/company/maju-foods/about/?trk=public_profile");
const sinar = company("comp_01jbz6w0m0k8q9x2r3s4t5v6c2", "Sinar Kapital", "vip_client", null);
const moved = company("comp_01jbz6w0m0k8q9x2r3s4t5v6c3", "Kenanga Analytics", "prospective_client", "https://www.linkedin.com/company/kenanga/");
const job = (id: string, role: string): JobRow => ({
  url: `https://www.linkedin.com/jobs/view/${id}`, company: "Maju Foods Bhd", role, location: "Kuala Lumpur, Malaysia",
  date_posted: "2026-12-01", date_posted_estimate: "", summary: "",
});

/** The agency's clients by category, the companies followed, and what each call asked for. */
function serve(follows: Schemas["LeadFollow"][]) {
  const asked: { path: string; query: Record<string, unknown> }[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    const query = init?.params?.query ?? {};
    asked.push({ path, query });
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/lead-follows") return Promise.resolve(ok({ items: follows }));
    if (path === "/v1/folders") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/companies/{companyId}") {
      const id = (init as { params?: { path?: { companyId?: string } } } | undefined)?.params?.path?.companyId;
      return Promise.resolve(id === moved.id ? ok(moved) : { data: undefined, error: { error: { code: "NOT_FOUND" } }, response: new Response(null, { status: 404 }) });
    }
    if (path === "/v1/companies") {
      const items = [maju, sinar].filter((c) => c.category === query.category);
      return Promise.resolve(ok({ items, nextCursor: null }));
    }
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  return asked;
}

describe("Leads › Clients (1.168.0)", () => {
  it("lists the companies in the client categories, and follows one", async () => {
    const asked = serve([]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ companyId: maju.id, linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" }));
    stopCompanion = fakeCompanion(() => null, "1.18.1").stop;
    renderWithClient(<LeadClients canManage canFolders onOpenLead={vi.fn()} />);
    expect(await screen.findByRole("link", { name: "Maju Foods Bhd" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sinar Kapital" })).toBeTruthy();
    const cats = within(screen.getByRole("group", { name: "Clients are companies in" }));
    expect(cats.getAllByRole("button", { pressed: true }).map((b) => b.textContent), "the categories that say client, until chosen")
      .toEqual(expect.arrayContaining([expect.stringMatching(/client/i)]));
    expect(asked.filter((a) => a.path === "/v1/companies").map((a) => a.query.category)).toEqual(expect.arrayContaining(["signed_client", "vip_client"]));
    expect(screen.getByText("No LinkedIn page")).toBeTruthy(); // Sinar: none
    expect(screen.queryByRole("checkbox", { name: /Pull .* job ads/ }), "only followed companies are pulled").toBeNull();

    fireEvent.click(within(screen.getByRole("row", { name: /Maju Foods Bhd/ })).getByRole("button", { name: "Follow" }));
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/lead-follows/{companyId}", { params: { path: { companyId: maju.id } } }); });
  });

  it("pulls the followed companies' LinkedIn jobs, keeps LinkedIn's number, and saves the picked ones into a folder", async () => {
    serve([
      { companyId: maju.id, linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" },
      { companyId: sinar.id, linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" },
    ]);
    vi.spyOn(api, "GET").mockClear();
    const fake = fakeCompanion((action) => {
      if (action === "companyId") return { result: { company_id: "1234567" } };
      if (action === "jobSearchBegin") return { result: { tab_id: 7 } };
      if (action === "jobSearchEnd" || action === "cancel") return { result: {} };
      if (action === "jobSearchRead") return { result: { jobs: [job("4100000001", "Finance Manager"), job("4100000002", "HR Lead")], page: 1, signature: "s1", empty: false, loading: false, has_next: false, at_bottom: true } };
      return { error: `unexpected ${action}` };
    }, "1.18.1");
    stopCompanion = fake.stop;
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { items?: { url: string }[] } }) => Promise.resolve(ok(
      path === "/v1/job-leads/known" ? { items: (init.body.items ?? []).map(() => ({ jobLeadId: null, by: null })) }
        : path === "/v1/job-leads/capture-batch" ? { items: (init.body.items ?? []).map((_, n) => ({ jobLeadId: `lead_new_${String(n)}`, created: true, already: null })), created: 1, already: 0 }
          : path === "/v1/lead-follows/{companyId}/pulled" ? { companyId: maju.id, linkedinCompanyId: "1234567", lastPulledAt: "2026-12-10T00:00:00Z", createdAt: "2026-12-10T00:00:00Z" }
            : { items: [] },
    ))) as never);
    renderWithClient(<LeadClients canManage canFolders={false} onOpenLead={vi.fn()} />);
    const pull = await screen.findByRole<HTMLButtonElement>("button", { name: "Pull job ads (1)" }); // Sinar has no LinkedIn page: not ticked
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Pull Sinar Kapital's job ads" }).disabled, "nor can it be").toBe(true);
    await waitFor(() => { expect(pull.disabled).toBe(false); });
    fireEvent.click(pull);

    expect(await screen.findByText(/Pulled 1 company: 2 jobs\./)).toBeTruthy();
    expect(fake.asked.find((a) => a.action === "companyId")?.args, "its page as the companion opens it, however it was saved")
      .toMatchObject({ company_url: "https://www.linkedin.com/company/maju-foods/" });
    expect(fake.asked.find((a) => a.action === "jobSearchBegin")?.args).toMatchObject({ use_open: false, query: "", company_id: "1234567", max_pages: 2 });
    const pulled = post.mock.calls.findIndex((c) => c[0] === "/v1/lead-follows/{companyId}/pulled");
    expect(sentBody(post, pulled)).toEqual({});
    expect(put.mock.calls, "LinkedIn's number kept for everyone (1.254.9)").toEqual([["/v1/companies/{companyId}/linkedin-number", {
      params: { path: { companyId: maju.id } }, body: { companyUrl: "https://www.linkedin.com/company/maju-foods/", linkedinCompanyId: "1234567" } }]]);

    const list = screen.getByRole("region", { name: "Jobs found on LinkedIn" });
    fireEvent.click(await within(list).findByRole("checkbox", { name: "Pick HR Lead at Maju Foods Bhd" }));
    fireEvent.click(within(list).getByRole("button", { name: "Save selected (1)" }));
    expect(await within(list).findByText("Saved 1.")).toBeTruthy();
  });

  it.each([
    ["showed no job", null],
    ["failed", "The LinkedIn job search changed (f_C). The jobs found are kept: start again to read more."],
  ])("offers to check a company's LinkedIn page again when the search by its kept number %s, and keeps the rest (1.254.9)", async (_, failure) => {
    const withPage = company(sinar.id, "Sinar Kapital", "vip_client", "https://www.linkedin.com/company/sinar-kapital/");
    serve([maju, withPage].map((c) => ({ companyId: c.id, linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" })));
    const usual = vi.mocked(api.GET).getMockImplementation() as unknown as (...a: unknown[]) => Promise<unknown>;
    vi.mocked(api.GET).mockImplementation(((path: string, init?: { params?: { query?: { category?: string }; path?: { companyId?: string } } }) => {
      if (path === "/v1/companies" && init?.params?.query?.category === "vip_client") return Promise.resolve(ok({ items: [withPage], nextCursor: null }));
      if (path !== "/v1/companies/{companyId}/linkedin-number") return usual(path, init);
      const its = init?.params?.path?.companyId === maju.id ? { companyUrl: "https://www.linkedin.com/company/maju-foods/", linkedinCompanyId: "11" }
        : { companyUrl: "https://www.linkedin.com/company/sinar-kapital/", linkedinCompanyId: "22" };
      return Promise.resolve(ok({ kept: { ...its, linkedinCompanyName: null, readAt: "2026-12-01T00:00:00Z", due: false } }));
    }) as never);
    vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { items?: unknown[] } }) => Promise.resolve(ok(
      path === "/v1/job-leads/known" ? { items: (init.body.items ?? []).map(() => ({ jobLeadId: null, by: null })) } : {}))) as never);
    let searched = "";
    const fake = fakeCompanion((action, args) => {
      if (action === "companyId") return { result: { company_id: "33" } };
      if (action === "jobSearchBegin") { searched = String(args.company_id); return { result: { tab_id: 7 } }; }
      if (action === "jobSearchRead") {
        if (failure && searched === "22") return { error: failure };
        const jobs = searched === "11" ? [job("4100000001", "Finance Manager")] : searched === "33" ? [{ ...job("4100000009", "HR Lead"), company: "Sinar Kapital" }] : [];
        return { result: { jobs, page: 1, signature: searched, empty: jobs.length === 0, loading: false, has_next: false, at_bottom: true } };
      }
      return { result: {} };
    }, "1.18.1");
    stopCompanion = fake.stop;
    renderWithClient(<LeadClients canManage canFolders={false} onOpenLead={vi.fn()} />);
    const pull = await screen.findByRole<HTMLButtonElement>("button", { name: "Pull job ads (2)" });
    await waitFor(() => { expect(pull.disabled).toBe(false); });
    fireEvent.click(pull);
    expect(await screen.findByText(/No jobs found at Sinar Kapital\./)).toBeTruthy();
    expect(fake.asked.some((a) => a.action === "companyId"), "both numbers were kept").toBe(false);
    if (failure) expect(screen.getByText(`Sinar Kapital: ${failure}`)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Check its LinkedIn page again" }));
    expect(await screen.findByText(/Pulled 2 companies: 2 jobs\./), "with the job already found").toBeTruthy();
    expect(fake.asked.filter((a) => a.action === "companyId").map((a) => a.args.company_url)).toEqual(["https://www.linkedin.com/company/sinar-kapital/"]);
    expect(screen.queryByText(/No jobs found at|^Sinar Kapital: /), "pulled now").toBeNull();
    expect(screen.getByRole("checkbox", { name: "Pick Finance Manager at Maju Foods Bhd" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Pick HR Lead at Sinar Kapital" })).toBeTruthy();
  });

  it("offers the pull only with the companion that reads LinkedIn jobs", async () => {
    serve([{ companyId: maju.id, linkedinCompanyId: "1234567", lastPulledAt: "2026-12-09T00:00:00Z", createdAt: "2026-12-01T00:00:00Z" }]);
    stopCompanion = fakeCompanion(() => null, "1.16.0").stop;
    renderWithClient(<LeadClients canManage canFolders={false} onOpenLead={vi.fn()} />);
    expect(await screen.findByText(/Needs the LinkedIn companion 1\.17\.1/)).toBeTruthy();
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Pull job ads (1)" })).disabled).toBe(true);
    expect(screen.getByText("9 Dec 2026"), "when it was last pulled").toBeTruthy();
  });

  it("still shows a followed company outside the client categories, and none gone from HyPlug (review of 1.170.1)", async () => {
    serve([
      { companyId: moved.id, linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" },
      { companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6c9", linkedinCompanyId: null, lastPulledAt: null, createdAt: "2026-12-10T00:00:00Z" },
    ]);
    vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    stopCompanion = fakeCompanion(() => null, "1.18.1").stop;
    renderWithClient(<LeadClients canManage canFolders={false} onOpenLead={vi.fn()} />);
    const row = (await screen.findByRole("link", { name: "Kenanga Analytics" })).closest("tr") as HTMLElement;
    expect(within(row).getByRole("button", { name: "Following" })).toBeTruthy();
    expect(within(row).getByText("Prospective client")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(4); // the heading, Maju, Sinar, Kenanga: not the one gone
  });

  it("shows no pull tick boxes to someone who may only read leads", async () => {
    serve([{ companyId: maju.id, linkedinCompanyId: "1234567", lastPulledAt: null, createdAt: "2026-12-01T00:00:00Z" }]);
    stopCompanion = fakeCompanion(() => null, "1.18.1").stop;
    renderWithClient(<LeadClients canManage={false} canFolders={false} onOpenLead={vi.fn()} />);
    expect(await screen.findByRole("link", { name: "Maju Foods Bhd" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /^Pull / })).toBeNull();
    expect(screen.queryByRole("button", { name: /Pull job ads/ })).toBeNull();
  });
  it("lists the clients for a role that may not read the company's dropdowns (no settings:read), in HyPlug's own categories", async () => {
    const asked = serve([]);
    const get = vi.mocked(api.GET);
    const usual = get.getMockImplementation() as unknown as (...a: unknown[]) => Promise<unknown>;
    get.mockImplementation(((...a: unknown[]) => (a[0] === "/v1/settings/fields"
      ? Promise.resolve(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403)) : usual(...a))) as never);
    stopCompanion = fakeCompanion(() => null, "1.18.1").stop;
    renderWithClient(<LeadClients canManage canFolders={false} onOpenLead={vi.fn()} />);
    expect(await screen.findByRole("link", { name: "Maju Foods Bhd" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sinar Kapital" })).toBeTruthy();
    expect(asked.filter((a) => a.path === "/v1/companies").map((a) => a.query.category)).toEqual(["signed_client", "vip_client"]);
  });
});
