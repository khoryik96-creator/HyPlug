import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { changedReads, LinkedInChanged } from "./LinkedInChanged";
import { placeName, sampleHtml } from "./companionReads";
import { Problems } from "./Problems";
import { recipeWords } from "./recipeWords";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const now = new Date().toISOString();
const failing: Schemas["CompanionReadCount"] = {
  read: "people_search", companionVersion: "1.23.0", worked: 1, failed: 9, rescued: 0, doubted: 0, recentWorked: 0, recentFailed: 0,
  lastFailedAt: now, sampleAt: now, outline: null,
};
const fix = (status: Schemas["CompanionFixStatus"], more: Partial<Schemas["CompanionFix"]> = {}): Schemas["CompanionFix"] => ({
  id: "cfx_01hzz0000000000000000000ab", read: "people_search", companionVersion: "1.23.0", status, reason: null, origin: "owner",
  evidence: { failingPages: 0, rescuedPages: 0, workingPages: 0, reporters: 0 },
  changes: status === "ready" || status === "applied" || status === "trial"
    ? [{ key: "hr.card", before: ["li.reusable-search__result-container"], after: ["[data-view-name=\"people-result\"]", "li.reusable-search__result-container"], foundBefore: 0, foundAfter: 10 }]
    : [],
  askedAt: now, decidedAt: status === "applied" ? now : null, ...more,
});
const overview = (fixes: Schemas["CompanionFix"][] = [], reads = [failing]): Schemas["CompanionActions"] => ({
  actions: [], reads, pageLocationsVersion: 1, fixes,
});

describe("LinkedIn changed <read>, for owners and admins", () => {
  it("copies the failed read's page sample as HTML for a developer, and asks the AI for a fix", async () => {
    const sample: Schemas["CompanionPageSample"] = {
      read: "people_search", companionVersion: "1.23.0", keys: ["hr.card"], cut: false, keptAt: now,
      nodes: [{ tag: "main", depth: 0 }, { tag: "ul", depth: 1, attrs: { role: "list" } }, { tag: "li", depth: 2, attrs: { class: "people-result" }, text: "Aa·3 Aa·4" }],
    };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      ok(path === "/v1/companion/actions" ? overview() : sample))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(fix("suggesting")));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    const card = await screen.findByRole("article", { name: "LinkedIn changed People search (Find HR)" });
    expect(within(card).getByText(/9 of the last 10 reads failed/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Copy page sample" }));
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith(sampleHtml(sample)); });
    expect(get).toHaveBeenCalledWith("/v1/companion/samples/{read}", { params: { path: { read: "people_search" }, query: { companionVersion: "1.23.0" } } });
    expect(await within(card).findByText(/Copied: paste it/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Suggest a fix" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/companion/fixes", expect.anything()); });
    expect(sentBody(post)).toEqual({ read: "people_search", companionVersion: "1.23.0" });
  });

  it("puts the latest failure first, marked, and folds away those an update of the companion comes before", async () => {
    const at = (day: number, read: string, companionVersion: string, failed: number): Schemas["CompanionReadCount"] =>
      ({ ...failing, read, companionVersion, failed, lastFailedAt: `2026-12-${String(day)}T04:12:00Z`, sampleAt: `2026-12-${String(day)}T04:12:00Z` });
    // As the server sends them: the most failed first.
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [
      at(21, "company_about", "1.9.0", 15), at(20, "people_search", "1.25.2", 5), at(22, "company_people", "1.25.2", 3), at(21, "company_people", "1.25.0", 3),
    ])));
    renderWithClient(<LinkedInChanged latest="1.25.2" />);
    const [first] = await screen.findAllByRole("article");
    expect(within(first as HTMLElement).getByText("Latest")).toBeTruthy();
    expect(within(first as HTMLElement).getByText(/the last on Tue,? 22 Dec 2026/)).toBeTruthy();
    const old = screen.getByText("From older companions (2)").closest("details") as HTMLElement;
    expect(old.hasAttribute("open")).toBe(false);
    const shown = [...document.querySelectorAll("article")].map((a) => `${a.getAttribute("aria-label") ?? ""}${old.contains(a) ? " (folded)" : ""}`);
    expect(shown).toEqual(["LinkedIn changed Company people", "LinkedIn changed People search (Find HR)",
      "LinkedIn changed Company page (folded)", "LinkedIn changed Company people (folded)"]);
    expect(screen.getAllByText("Latest")).toHaveLength(1);
    expect(within(old).getByText(/Update these companions to 1.25.2 first/)).toBeTruthy();
    expect(screen.queryByText(/is out\./)).toBeNull();
  });

  it("shows the latest failure open while nobody uses the newest companion yet, and says to update first", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [
      { ...failing, companionVersion: "1.25.2" }, { ...failing, read: "company_about", companionVersion: "1.9.0" },
    ])));
    renderWithClient(<LinkedInChanged latest="1.25.3" />);
    const card = await screen.findByRole("article", { name: "LinkedIn changed People search (Find HR)" });
    expect(within(card).getByText("Latest")).toBeTruthy();
    expect(card.closest("details")).toBeNull();
    expect(screen.getByText("Companion 1.25.3 is out.")).toBeTruthy();
    expect(screen.queryByText(/Nothing has failed/)).toBeNull();
    expect(screen.getByText("From older companions (1)")).toBeTruthy();
  });

  it("says when nothing failed on the newest companion in use, and when it did with no page sample kept", async () => {
    const newest = { ...failing, companionVersion: "1.25.3", worked: 5, failed: 0, lastFailedAt: null, sampleAt: null };
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [failing, newest])));
    renderWithClient(<LinkedInChanged latest="1.25.3" />);
    expect(await screen.findByText("Nothing has failed on companion 1.25.3, the newest in use, in the last 7 days.")).toBeTruthy();
    expect(screen.queryByText("Latest")).toBeNull();
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [failing, { ...newest, worked: 0, failed: 5, lastFailedAt: now }])));
    renderWithClient(<LinkedInChanged latest="1.25.3" />);
    expect(await screen.findByText(/Reads failed on companion 1.25.3 too, the newest in use, with no page sample kept/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has failed/)).toBeNull();
  });

  it.each(["applied", "ready", "trial"] as const)("never folds away a fix that is %s: it works on every companion", async (status) => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix(status, { companionVersion: "1.25.2" })], [
      { ...failing, companionVersion: "1.25.2" }, { ...failing, read: "company_people", companionVersion: "1.25.2" },
      { ...failing, companionVersion: "1.25.3", lastFailedAt: "2030-01-01T00:00:00Z" },
    ])));
    renderWithClient(<LinkedInChanged latest="1.25.3" />);
    const button = await screen.findByRole("button", { name: { applied: "Undo", ready: "Apply", trial: "Keep it now" }[status] });
    expect(button.closest("details")).toBeNull();
    expect(screen.getByText("From older companions (1)")).toBeTruthy();
    expect(within(screen.getAllByRole("article")[0] as HTMLElement).getByText("companion 1.25.3")).toBeTruthy();
  });

  it("shows the checked fix in plain words, and applies it", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("ready")])));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(fix("applied")));
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    expect(await screen.findByText(/Find HR result cards: 0 found →/)).toBeTruthy();
    expect(screen.getByText("10 found")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Suggest/ })).toBeNull(); // one fix at a time
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/companion/fixes/{fixId}/decision", { params: { path: { fixId: "cfx_01hzz0000000000000000000ab" } }, body: { decision: "apply" } });
    });
  });

  it("shows a read that began to fail today though a week of good reads came before it", async () => {
    const read = { ...failing, worked: 202, failed: 30, recentWorked: 2, recentFailed: 30 };
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [read])));
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    expect(await screen.findByText(/^30 of the 32 reads since yesterday failed/)).toBeTruthy();
    expect(changedReads(overview([], [{ ...read, recentWorked: 170 }]))).toEqual([]); // one slow page among many
  });

  it("offers Undo once applied, even when the read works again", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("applied")], [{ ...failing, worked: 30, failed: 0, sampleAt: null }])));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(fix("undone")));
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    expect(await screen.findByText(/every companion of the agency uses it within the hour/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy page sample" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => { expect(sentBody(post)).toEqual({ decision: "undo" }); });
  });

  it("says so honestly when no selector can fix it", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("no_fix", { origin: "auto", reason: "Every place this read looks for is still on the page." })])));
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    expect(await screen.findByText("No safe fix found — copy the page sample for a developer.")).toBeTruthy();
    expect(screen.getByText(/still on the page/)).toBeTruthy();
    expect(screen.queryByText("Found by HyPlug")).toBeNull(); // nothing was found
    expect(screen.getByRole("button", { name: "Copy page sample" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Suggest another fix" })).toBeTruthy();
  });

  it("sends nobody to a developer when only an older companion trips over the page", async () => {
    const reason = "An older LinkedIn companion reads this page another way, and no fix can change that: update the companion.";
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("no_fix", { reason })])));
    renderWithClient(<LinkedInChanged latest="1.23.0" />);
    expect(await screen.findByText("Update the LinkedIn companion.")).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.queryByText(/No safe fix found/)).toBeNull();
  });

  it("shows a fix being tried with its reads and checks, to keep now or stop", async () => {
    const change = fix("trial").changes[0] as Schemas["CompanionFixChange"];
    const trial = fix("trial", {
      origin: "auto", confidence: "high", evidence: { failingPages: 3, rescuedPages: 0, workingPages: 1, reporters: 2 },
      trial: { startedAt: now, endsAt: now, dropped: 0, reads: [{ read: "people_search", worked: 14, failed: 0, fellBack: 1 }, { read: "profile", worked: 2, failed: 0, fellBack: 0 }] },
      changes: [{ ...change, results: [
        { sample: "csm_1", kind: "failed", passed: true, found: 10 }, { sample: "csm_2", kind: "failed", passed: true, found: 8 },
        { sample: "csm_3", kind: "failed", passed: true, found: 10 }, { sample: "csm_4", kind: "worked", passed: true, found: 6 },
      ] }],
    });
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([trial])));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(fix("applied")));
    renderWithClient(<LinkedInChanged />);
    expect(await screen.findByText(/^Being tried since/)).toBeTruthy();
    expect(screen.getByText(/14 reads worked, 1 failed/)).toBeTruthy();
    expect(screen.getByText("Found by HyPlug")).toBeTruthy();
    expect(screen.getByText("Right on all 3 pages the read failed on from 2 people · 1 page it worked on reads the same")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Suggest/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => { expect(sentBody(post)).toEqual({ decision: "undo" }); });
    fireEvent.click(screen.getByRole("button", { name: "Keep it now" }));
    await waitFor(() => { expect(sentBody(post, 1)).toEqual({ decision: "apply" }); });
  });

  it("says why a fix waits for an owner, where a recipe looks, and on which page a place was wrong", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("ready", {
      origin: "auto", confidence: "medium", note: "Apply it yourself: this place decides who is read.",
      evidence: { failingPages: 2, rescuedPages: 0, workingPages: 0, reporters: 1 },
      changes: [{
        key: "about.name", before: [], after: [], foundBefore: 0, foundAfter: 1,
        recipesBefore: [{ v: 1, from: "main", steps: [{ find: "h1" }, { nth: 0 }] }],
        recipesAfter: [{ v: 1, from: "main", steps: [{ find: "p" }, { text: ["industry", "website"] }, { prev: "p" }] }],
        results: [{ sample: "csm_1", kind: "failed", passed: true, found: 1 }, { sample: "csm_2", kind: "failed", passed: false, found: 0, check: "found nothing" }],
      }],
    })])));
    renderWithClient(<LinkedInChanged />);
    expect(await screen.findByText("Apply it yourself: this place decides who is read.")).toBeTruthy();
    expect(screen.getByText("Right on 1 of 2 pages the read failed on · no page it worked on to compare with")).toBeTruthy();
    expect(screen.getByText(/^Company page name: 0 found →/)).toBeTruthy();
    const words = document.querySelectorAll(".linkedin-fix-recipe");
    expect([...words].map((w) => w.textContent)).toEqual([
      "In the page's main part: find h1, the first one.",
      "In the page's main part: find p, saying “industry” or “website”, go back to the one before p.",
    ]);
    expect(screen.getByText(/✗ a page that failed: found nothing/)).toBeTruthy();
  });

  it("says for a week what became of a fix tried, not one a newer fix replaced", async () => {
    const stopped = fix("rolled_back", {
      origin: "auto", decidedAt: now, reason: "The read did not work again while it was tried.",
      trial: { startedAt: now, endsAt: now, dropped: 0, reads: [{ read: "people_search", worked: 2, failed: 4, fellBack: 2 }] },
    });
    const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const quiet = { ...failing, failed: 0, sampleAt: null };
    expect(changedReads(overview([fix("rolled_back", { decidedAt: old, reason: "x" })], [quiet]))).toEqual([]);
    expect(changedReads(overview([fix("undone", { decidedAt: now, reason: "Replaced by a newer fix of the same places." })], [quiet]))).toEqual([]);
    expect(changedReads(overview([fix("undone", { decidedAt: now, reason: null })], [quiet]))).toEqual([]); // an owner's own Undo
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([stopped])));
    renderWithClient(<LinkedInChanged />);
    expect(await screen.findByText("Fix stopped (2 reads worked, 6 failed)")).toBeTruthy();
    expect(screen.getByText("The read did not work again while it was tried.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Suggest another fix" })).toBeTruthy();
  });

  it("links to the AI's settings when the key was refused", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([fix("failed", { reason: "The AI provider refused the key: check it in Settings > AI provider" })])));
    renderWithClient(<LinkedInChanged />);
    expect((await screen.findByRole("link", { name: "Settings > AI provider" })).getAttribute("href")).toBe("#/ai-provider");
  });

  it("is about a read that fails, not one slow page among many", async () => {
    expect(changedReads(overview([], [{ ...failing, worked: 40, failed: 1 }]))).toEqual([]);
    expect(changedReads(overview([], [{ ...failing, worked: 40, failed: 4 }]))).toEqual([]);
    expect(changedReads(overview([], [{ ...failing, worked: 16, failed: 4 }]))).toHaveLength(1); // LinkedIn changes a page for some people first
    expect(changedReads(overview([], [{ ...failing, worked: 0, failed: 1 }]))).toHaveLength(1); // just tried, to copy its sample
    const rare = { ...failing, companionVersion: "1.26.0", worked: 40, failed: 1 };
    vi.spyOn(api, "GET").mockResolvedValue(ok(overview([], [failing, rare])));
    renderWithClient(<LinkedInChanged latest="1.26.0" />);
    expect(await screen.findByText("On companion 1.26.0, the newest in use, a read fails only now and then.")).toBeTruthy();
    expect(screen.queryByText(/no page sample kept|Nothing has failed/)).toBeNull();
  });

  it("writes every step of a recipe in plain words", () => {
    const all = recipeWords({
      v: 1, from: "scope",
      steps: [{ find: "span" }, { up: "li" }, { next: "div" }, { part: 1 }, { is: "p" }, { not: ".x" }, { inside: "main" }, { outside: "aside" }, { has: "a" },
        { textStarts: ["Current"] }, { label: ["industry"] }, { links: "company" }, { keep: "visible" }, { named: true }, { outer: true }, { nth: -1 }, { nth: 2 }],
      value: [{ find: "p" }],
    }).map((p) => (typeof p === "string" ? p : `<${p.css}>`)).join("");
    expect(all).toBe("In each result: find <span>, go up to <li>, go on to the next <div>, take the part around it, that is <p>, that is not <.x>"
      + ", inside <main>, not inside <aside>, holding <a>, beginning with “Current”, labelled “industry”, linking to a company page, shown on the page"
      + ", naming something (not only LinkedIn's words), the outermost ones, the last one, number 3; its value: find <p>.");
  });

  it("shows nothing when LinkedIn changed nothing, and only to owners and admins on Problems", async () => {
    expect(changedReads(overview([fix("dismissed")], [{ ...failing, failed: 0, worked: 5, sampleAt: null }]))).toEqual([]);
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      ok(path === "/v1/problems" ? { items: [], version: "1.207.0", newProblems: 0, newPeople: 0 } : overview()))) as never);
    renderWithClient(<Problems />);
    expect(await screen.findByText(/Nothing new since 1.207.0/)).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith("/v1/companion/actions");
    cleanup();
    renderWithClient(<Problems canFixLinkedIn />);
    expect(await screen.findByRole("article", { name: "LinkedIn changed People search (Find HR)" })).toBeTruthy();
  });

  it("names page locations and writes the sample as nested HTML", () => {
    expect(placeName("hr.card")).toBe("Find HR result cards");
    expect(placeName("search.card.lite")).toBe("Search result cards (lite)");
    expect(placeName("job.postedAgo")).toBe("Job ad posted ago");
    expect(placeName("about.facts")).toBe("Company page facts (industry, size, website)");
    expect(placeName("hr.person.name")).toBe("Find HR person's name");
    const html = sampleHtml({
      read: "job_ad", companionVersion: "1.23.0", keys: [], cut: true, keptAt: "2026-12-15T01:00:00Z",
      nodes: [{ tag: "main", depth: 0 }, { tag: "h1", depth: 1, text: "Aa·5 & co" }, { tag: "div", depth: 1, attrs: { hidden: "", "aria-label": "Job \"details\"" } }],
    });
    expect(html.split("\n").slice(3)).toEqual([
      "<main>", "  <h1>Aa·5 &amp; co", "  </h1>", "  <div hidden aria-label=\"Job &quot;details&quot;\">", "  </div>", "</main>",
    ]);
    expect(html).toContain("The page had more than the sample holds.");
  });
});
