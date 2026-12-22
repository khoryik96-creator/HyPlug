import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testCandidate } from "../test-utils";
import { LeadFinder } from "./LeadFinder";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FINDER = ["leads:read", "leads:manage", "candidates:read", "documents:read"] as Schemas["Permission"][];
const aina = testCandidate({ id: "cand_aina", fullName: "Aina Rahman" });
const cv: Schemas["Document"] = {
  id: "doc_read", candidateId: aina.id, source: "original", uploadedAs: "original", main: false, fileName: "Aina_CV.pdf", contentType: "application/pdf", sizeBytes: 1000, sha256: "x",
  status: "extracted", pageCount: 2, extractor: null, errorMessage: null, extractionWarnings: [], parseStatus: null, parseError: null, pdfStatus: null,
  createdAt: "2026-11-02T03:00:00Z", updatedAt: "2026-11-02T03:00:00Z",
};
const web = (id: string, over: Partial<Schemas["LeadWebResult"]> = {}): Schemas["LeadWebResult"] => ({
  id, title: "Senior Data Engineer", companyName: "Axiata", location: "Kuala Lumpur", url: "https://careers.axiata.com/job/senior-data-engineer-77",
  portal: "company_site", snippet: null, postedAt: null, relevance: 74, why: ["Title matches Senior Data Engineer", "In Malaysia"],
  leadId: null, alreadyLead: false, saved: false, ...over,
});
const run = (over: Partial<Schemas["LeadRun"]> = {}): Schemas["LeadRun"] => ({
  id: "lrun_1", candidateId: aina.id, candidateName: "Aina Rahman", documentId: cv.id, status: "done", role: "Data Engineer",
  input: { candidateId: aina.id, documentId: cv.id, countries: ["Malaysia"], portals: ["jobstreet"] },
  titles: ["Data Engineer"], warning: null, error: null, looked: 4, found: 0, createdAt: "2026-12-09T02:00:00Z", finishedAt: "2026-12-09T02:00:30Z",
  warnings: ["A search failed: Tavily did not answer in time."], provider: "tavily", searchCalls: 6, results: [], webResults: [web("lwr_1")], ...over,
});
const suggestion = (over: Partial<Schemas["LeadTitleSuggestion"]> = {}): Schemas["LeadTitleSuggestion"] => ({
  id: "lts_1", status: "done", titles: ["Data Engineer", "Analytics Engineer", "Data Platform Engineer"], keywords: ["Airflow", "dbt"],
  error: null, createdAt: "2026-12-09T02:00:00Z", ...over,
});

function reads(runs: Schemas["LeadRun"][], one: Schemas["LeadRun"] = run(), suggested = suggestion()) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(aina));
    if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: [cv] }));
    if (path === "/v1/lead-finder/runs") return Promise.resolve(ok({ items: runs }));
    if (path === "/v1/lead-finder/runs/{leadRunId}") return Promise.resolve(ok(one));
    if (path === "/v1/lead-finder/title-suggestions/{leadTitleSuggestionId}") return Promise.resolve(ok(suggested));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

describe("lead finder: AI titles and the internet", () => {
  it("asks the AI for titles and searches the ones ticked too", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/lead-finder/title-suggestions"
      ? suggestion({ status: "asking", titles: [], keywords: [] }) : run({ status: "queued", webResults: undefined })))) as never);
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    expect(screen.getByText(/never names, contacts, employers or pay/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "✨ Suggest titles with AI" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/lead-finder/title-suggestions", { body: { candidateId: aina.id, documentId: "doc_read", countries: ["Malaysia"] } }); });
    const chips = await screen.findByRole("group", { name: /AI-suggested titles/ }, { timeout: 4000 });
    expect(within(chips).getByRole("button", { name: "Analytics Engineer" }).getAttribute("aria-pressed"), "all ticked at first").toBe("true");
    fireEvent.click(within(chips).getByRole("button", { name: "Data Platform Engineer" })); // untick
    expect(within(chips).getByText("Keywords: Airflow, dbt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Find leads" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect((sentBody(post, 1) as { titles: string[] }).titles).toEqual(["Data Engineer", "Analytics Engineer"]);
  });

  it("says when the AI is off", async () => {
    reads([]);
    vi.spyOn(api, "POST").mockResolvedValue(failure("LEAD_AI_OFF", "Suggesting titles needs the AI: set up an AI provider in Settings.", undefined, 422));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    fireEvent.click(screen.getByRole("button", { name: "✨ Suggest titles with AI" }));
    expect(await screen.findByText(/Suggesting titles needs the AI/)).toBeTruthy();
  });

  it("links Settings > AI provider when the company's AI key was refused", async () => {
    const failed = suggestion({ status: "failed", titles: [], keywords: [], error: "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)" });
    reads([], run(), failed);
    vi.spyOn(api, "POST").mockResolvedValue(ok(failed));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId={aina.id} />);
    await waitFor(() => { expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "CV" }).value).toBe("doc_read"); });
    fireEvent.click(screen.getByRole("button", { name: "✨ Suggest titles with AI" }));
    const link = await screen.findByRole("link", { name: "Settings > AI provider" });
    expect(link.getAttribute("href")).toBe("#/ai-provider");
    expect(link.closest("p")?.textContent).toBe("Your company's AI key was refused (an owner or admin can fix it in Settings > AI provider).");
  });

  it("shows the internet's ads after the company's own and saves one for the candidate", async () => {
    reads([run()]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ webResults: [web("lwr_1", { saved: true, leadId: "lead_7" })] })));
    renderWithClient(<LeadFinder permissions={FINDER} candidateId="" />);
    const found = await screen.findByRole("region", { name: "Leads found for Aina Rahman" });
    expect(within(found).getByText("A search failed: Tavily did not answer in time.")).toBeTruthy();
    expect(within(found).getByText(/internet searches \(Tavily\), 1 ads found/)).toBeTruthy();
    expect(within(found).getByText(/the internet's ads are below/)).toBeTruthy();
    const table = within(found).getByRole("table", { name: "Job ads on the internet for Aina Rahman" });
    expect(within(table).getByText("Careers page")).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: "Save Senior Data Engineer at Axiata" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/lead-finder/runs/{leadRunId}/web-saves", { params: { path: { leadRunId: "lrun_1" } }, body: { resultIds: ["lwr_1"] } });
    });
    expect(await within(table).findByText("✓ Saved")).toBeTruthy();
  });
});
