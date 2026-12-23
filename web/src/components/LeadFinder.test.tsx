import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testCandidate } from "../test-utils";
import { LeadFinder } from "./LeadFinder";
import { freshCount } from "./LeadFinderResults";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FINDER = ["leads:read", "leads:manage", "candidates:read", "documents:read", "companies:read", "contacts:read"] as Schemas["Permission"][];
const aina = testCandidate({ id: "cand_aina", fullName: "Aina Rahman" });
const doc = (over: Partial<Schemas["Document"]>): Schemas["Document"] => ({
  id: "doc_1", candidateId: aina.id, source: "original", uploadedAs: over.source ?? "original", main: false, fileName: "Aina_CV.pdf", contentType: "application/pdf", sizeBytes: 1000, sha256: "x",
  status: "extracted", pageCount: 2, extractor: null, errorMessage: null, extractionWarnings: [], parseStatus: null, parseError: null, pdfStatus: null,
  createdAt: "2026-11-02T03:00:00Z", updatedAt: "2026-11-02T03:00:00Z", ...over,
});
const cvs = [
  doc({ id: "doc_formatted", source: "formatted", fileName: "Aina (formatted).docx" }),
  doc({ id: "doc_unread", fileName: "Aina_old.pdf", status: "queued" }),
  doc({ id: "doc_read", fileName: "Aina_CV_2026.pdf" }),
];
const lead = (id: string, over: Partial<Schemas["JobLead"]> = {}): Schemas["JobLead"] => ({
  id, version: 1, sourceId: "lsrc_1", sourceKind: "careers_page", companyName: "Maju Data Sdn Bhd", companyId: null, companyLinkedinUrl: null, title: "Senior Data Engineer",
  location: "Kuala Lumpur, MY", url: "https://my.jobstreet.com/job/1", postedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-11-03T00:00:00Z", closedAt: null, status: "new", notes: null,
  origin: "feed", portal: "jobstreet", followUpOn: null, favorite: false, foundFor: [], ...over,
});
const input: Schemas["LeadRunInput"] = { candidateId: aina.id, documentId: "doc_read", countries: ["Malaysia"], portals: ["jobstreet"] };
const run = (over: Partial<Schemas["LeadRun"]> = {}): Schemas["LeadRun"] => ({
  id: "lrun_1", candidateId: aina.id, candidateName: "Aina Rahman", documentId: "doc_read", input, status: "done", role: "Data Engineer",
  titles: ["Data Engineer", "Senior Data Engineer", "ETL Developer"], warning: null, error: null, looked: 12, found: 2,
  warnings: [], provider: null, searchCalls: 0,
  createdAt: "2026-11-03T02:00:00Z", finishedAt: "2026-11-03T02:00:05Z",
  results: [
    { lead: lead("lead_1"), relevance: 82, why: ["Title matches Senior Data Engineer", "In Malaysia", "Posted 3 days ago"], saved: false, ignored: false },
    { lead: lead("lead_2", { companyName: "Kenanga Analytics", companyId: "comp_1", title: "Data Engineer", postedAt: "2026-08-01T00:00:00Z" }),
      relevance: 60, why: ["Title matches Data Engineer"], saved: true, ignored: false },
    { lead: lead("lead_3", { companyName: "Old Co", title: "ETL Developer" }), relevance: 40, why: [], saved: false, ignored: true },
  ],
  ...over,
});

function reads(runs: Schemas["LeadRun"][], one: Schemas["LeadRun"] = run()) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(aina));
    if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: cvs }));
    if (path === "/v1/lead-finder/runs") return Promise.resolve(ok({ items: runs }));
    if (path === "/v1/lead-finder/runs/{leadRunId}") return Promise.resolve(ok(one));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

describe("lead finder", () => {
  it("starts with the candidate from the address, offers only their CVs that can be used, and sends what was chosen", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", results: [] })));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    expect(await screen.findByText("Aina Rahman")).toBeTruthy();
    const cv = await screen.findByRole<HTMLSelectElement>("combobox", { name: "CV" });
    await waitFor(() => { expect(cv.value).toBe("doc_read"); });
    const options = within(cv).getAllByRole<HTMLOptionElement>("option");
    expect(options.map((o) => o.textContent), "a formatted CV is not offered").toEqual([expect.stringMatching(/^Aina_old\.pdf · .* \(not read yet\)$/), expect.stringMatching(/^Aina_CV_2026\.pdf · /)]);
    expect(options[0]?.disabled, "an unread CV cannot be picked").toBe(true);
    fireEvent.change(screen.getByLabelText(/Target role/), { target: { value: "Data Engineer" } });
    fireEvent.click(screen.getByRole("button", { name: "APAC" }));
    fireEvent.change(screen.getByLabelText("Other countries or cities"), { target: { value: "Penang, malaysia" } });
    expect(screen.queryByRole("group", { name: "Sites" }), "LinkedIn and JobStreet, nothing to choose").toBeNull();
    fireEvent.change(screen.getByLabelText("Seniority"), { target: { value: "senior" } });
    fireEvent.change(screen.getByLabelText("Leave out companies or industries"), { target: { value: "Acme" } });
    fireEvent.click(screen.getByRole("button", { name: "Find leads" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({
      candidateId: aina.id, documentId: "doc_read", targetRole: "Data Engineer", countries: ["Malaysia", "APAC", "Penang"],
      portals: ["jobstreet", "linkedin"], depth: "standard", filters: { seniority: "senior", excludeCompanies: "Acme" },
    });
  });

  it("adds any other country from the full list as a chip that can be taken off", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", results: [] })));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    const add = screen.getByRole<HTMLButtonElement>("button", { name: "Add a country" });
    const pick = (name: string) => { fireEvent.click(add); fireEvent.click(screen.getByRole("button", { name })); };
    pick("Saudi Arabia"); pick("Hong Kong"); pick("Kuwait");
    fireEvent.click(add);
    const offered = within(screen.getByRole("list", { name: "All countries" })).getAllByRole("listitem").map((x) => x.querySelector(".fav-pick")?.textContent);
    expect(offered).toEqual(expect.arrayContaining(["Singapore", "Turkey", "Qatar"]));
    expect(offered, "one chosen is not offered again").not.toContain("Saudi Arabia");
    fireEvent.click(within(screen.getByRole("list", { name: "All countries" })).getByRole("button", { name: "Singapore" }));
    expect(screen.getByRole("button", { name: "Singapore" }).getAttribute("aria-pressed"), "one with a button is ticked there").toBe("true");
    expect(screen.getByText(/The internet is searched for the first 3 \(Malaysia, Saudi Arabia, Hong Kong\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take off Hong Kong" }));
    expect(screen.queryByRole("button", { name: "Take off Hong Kong" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Malaysia" }));
    fireEvent.click(screen.getByRole("button", { name: "Find leads" }));
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ countries: ["Saudi Arabia", "Kuwait", "Singapore"] }); });
    expect(screen.queryByText(/The internet is searched for the first/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Other countries or cities"), { target: { value: "a1, a2, a3, a4, a5, a6, a7, a8, a9" } });
    expect(add.disabled, "12 places at most").toBe(true);
    expect(add.textContent).toContain("12 places at most");
  });

  it("adds one country for a name typed, not each one passed on the way", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", results: [] })));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    const type = (word: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Add a country" }));
      for (let n = 1; n <= word.length; n++) fireEvent.change(screen.getByLabelText("Find countries"), { target: { value: word.slice(0, n) } });
    };
    const chips = () => screen.queryAllByRole("button", { name: /^Take off / }).map((b) => b.textContent);
    type("saudi");
    expect(chips(), "nothing while typing").toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Saudi Arabia" }));
    expect(chips()).toEqual(["Saudi Arabia ×"]);
    type("uae");
    fireEvent.keyDown(screen.getByLabelText("Find countries"), { key: "Enter" });
    expect(chips()).toEqual(["Saudi Arabia ×", "United Arab Emirates ×"]);
    expect(post, "Enter picks, it does not start the search").not.toHaveBeenCalled();
  });

  it("asks for a candidate before it can look", async () => {
    reads([]);
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    expect(await screen.findByText("Pick a candidate.")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find leads" }).disabled).toBe(true);
  });

  it("shows the run already going when another cannot start", async () => {
    const get = reads([]);
    vi.spyOn(api, "POST").mockResolvedValue(failure("LEAD_RUN_BUSY", "You have a Lead finder run going already.", { runId: "lrun_9" }, 409));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    fireEvent.click(screen.getByRole("button", { name: "Find leads" }));
    expect(await screen.findByText(/run going already/)).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Leads found for Aina Rahman" })).toBeTruthy();
    expect(get.mock.calls.some((c: unknown[]) => c[0] === "/v1/lead-finder/runs/{leadRunId}" && JSON.stringify(c[1]).includes("lrun_9"))).toBe(true);
  });

  it("shows a run's results with their search relevance; saves, saves the selected and ignores", async () => {
    reads([run()]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run()));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    const found = await screen.findByRole("region", { name: "Leads found for Aina Rahman" });
    expect(within(found).getByText(/Data Engineer · Senior Data Engineer · ETL Developer/)).toBeTruthy();
    expect(within(found).getByRole("columnheader", { name: "Search relevance" })).toBeTruthy();
    expect(within(found).getByText("average search relevance").previousSibling?.textContent).toBe("61");
    expect(within(found).queryByText("Old Co"), "ignored results are hidden").toBeNull();
    expect(within(found).getByText("✓ Saved")).toBeTruthy();
    expect(within(found).getByRole("button", { name: "Link Maju Data Sdn Bhd to a company" })).toBeTruthy();
    expect(within(found).getByRole("button", { name: "Find HR for Kenanga Analytics" })).toBeTruthy();

    fireEvent.click(within(found).getByRole("button", { name: "Save Senior Data Engineer at Maju Data Sdn Bhd" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/lead-finder/runs/{leadRunId}/saves");
    expect(sentBody(post)).toEqual({ leadIds: ["lead_1"] });

    fireEvent.click(within(found).getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(within(found).getByRole("button", { name: /Save selected \(1\)/ }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1), "a saved result is not picked again").toEqual({ leadIds: ["lead_1"] });

    fireEvent.click(within(found).getByRole("button", { name: "Ignore: Senior Data Engineer at Maju Data Sdn Bhd" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
    expect(post.mock.calls[2]?.[0]).toBe("/v1/lead-finder/runs/{leadRunId}/ignores");
    expect(sentBody(post, 2)).toEqual({ leadIds: ["lead_1"], ignored: true });

    fireEvent.click(within(found).getByRole("checkbox", { name: "Hide ignored (1)" }));
    fireEvent.click(within(found).getByRole("button", { name: "Undo ignore: ETL Developer at Old Co" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(4); });
    expect(sentBody(post, 3)).toEqual({ leadIds: ["lead_3"], ignored: false });
  });

  it("refreshes the earlier searches once the run shown finishes", async () => {
    const queued = run({ status: "queued", role: null, titles: [], results: [], finishedAt: null });
    let finished = false;
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/lead-finder/runs") return Promise.resolve(ok({ items: [finished ? run() : queued] }));
      if (path === "/v1/lead-finder/runs/{leadRunId}") return Promise.resolve(ok(finished ? run() : queued));
      return Promise.reject(new Error(`unexpected GET ${path}`));
    }) as never);
    const lists = () => get.mock.calls.filter((c: unknown[]) => c[0] === "/v1/lead-finder/runs").length;
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    expect(await screen.findByText(/Looking through the open leads/)).toBeTruthy();
    const before = lists();
    finished = true;
    expect(await screen.findByText("average search relevance", undefined, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => { expect(lists()).toBeGreaterThan(before); });
  });

  it("says why the role looked for is not the one typed in, and when a run stopped", async () => {
    const warning = "The target role \"Chef\" does not suit this CV's kind of work, so Lead finder looked for \"Data Engineer\" instead.";
    reads([run({ warning })], run({ warning }));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    expect(await screen.findByText(warning)).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    reads([run({ status: "failed", error: "the CV is no longer there", results: [] })], run({ status: "failed", error: "the CV is no longer there", results: [] }));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    expect(await screen.findByText("This search stopped: the CV is no longer there. Try again.")).toBeTruthy();
  });

  it("counts results posted, or first seen, in the last 14 days", () => {
    const now = Date.parse("2026-11-20T00:00:00Z");
    const r = (postedAt: string | null, firstSeenAt: string) => ({ lead: lead("x", { postedAt, firstSeenAt }), relevance: 1, why: [], saved: false, ignored: false });
    expect(freshCount([r("2026-11-10T00:00:00Z", "2026-11-10T00:00:00Z"), r("2026-10-01T00:00:00Z", "2026-11-19T00:00:00Z"), r(null, "2026-11-19T00:00:00Z")], now)).toBe(2);
  });
});
