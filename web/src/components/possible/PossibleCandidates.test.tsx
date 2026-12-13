import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { Highlighted, PossibleCandidates, tidySnippet } from "./PossibleCandidates";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SEE: Permission[] = ["matching:read", "candidates:read", "documents:read", "pipeline:read"];

describe("possible candidates", () => {
  it("are not looked for without the permissions", () => {
    const get = vi.spyOn(api, "GET");
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={["matching:read"]} />);
    expect(screen.queryByRole("group", { name: "Possible candidates" })).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it("show where the CV has the job's words, and add someone to the job", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [{ candidateId: "cand_1", candidateName: "Aina", currentTitle: "Auditor", rank: 0.6,
      snippet: "Aina aina@x.com +60 12 345 6789 statutory [[audit]] of listed [[groups]] … [[Audit]] lead" }], needsText: false }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "pipeline:update"]} />);
    expect(await screen.findByText("Aina")).toBeTruthy();
    // Folded under the pipeline, with how many there are.
    expect(screen.getByRole("group", { name: "Possible candidates" }).querySelector("summary")?.textContent).toBe("Possible candidates1");
    expect(screen.getByLabelText("Matched words").textContent).toBe("2 matched:auditgroups"); // once each
    const excerpt = document.querySelector(".suggestion-snippet");
    expect(excerpt?.textContent).toBe("Aina statutory audit of listed groups … Audit lead"); // contact details are on the profile
    expect(excerpt?.querySelector("mark")?.textContent).toBe("audit");
    fireEvent.click(screen.getByRole("button", { name: "Add Aina to the job" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ candidateId: "cand_1" });
  });

  it("say why someone found by meaning matches, though their CV shares none of the job's words", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [{ candidateId: "cand_2", candidateName: "Nurul", currentTitle: "Talent Acquisition Partner", rank: 0.9, snippet: "",
        why: { score: 0.91, strength: "strong", title: "Talent Acquisition Partner", titleWhen: "now", family: "recruitment", level: "Executive",
          passage: "Hired 120 engineers a year", words: [] } }],
      meaning: { status: "ready", understood: { role: "recruiter", family: "recruitment", describes: false } }, needsText: false,
    }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect(await screen.findByText("Nurul")).toBeTruthy();
    expect(document.querySelector(".why-line")?.textContent)
      .toBe("Strong matchas Talent Acquisition Partner (now) · recruitmentHired 120 engineers a year"); // no level: the job names none
    expect(document.querySelector(".suggestion-snippet")).toBeNull();
    expect(screen.queryByLabelText("Matched words")).toBeNull();
  });

  it("quote a CV once: where it matches by meaning, with the job's words it has as chips", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [{ candidateId: "cand_3", candidateName: "Priya", currentTitle: "HR Executive (Recruitment)", rank: 0.8,
        snippet: "HR Executive ([[Recruitment]]) … walk-in [[interviews]]",
        why: { score: 0.6, strength: "good", title: "HR Executive (Recruitment)", titleWhen: "now", family: "recruitment", level: "Executive",
          passage: "Recruitment of operators and engineers: walk-in interviews", words: ["Recruitment", "interviews"] } }],
      meaning: { status: "ready", understood: { role: "talent acquisition manager", family: "recruitment", level: 5, levelName: "Manager", describes: false } },
      needsText: false,
    }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect(await screen.findByText("Priya")).toBeTruthy();
    expect(document.querySelector(".why-line")?.textContent) // the job names a level: theirs is shown
      .toBe("Good matchas HR Executive (Recruitment) (now) · recruitment · level: executiveRecruitment of operators and engineers: walk-in interviews");
    expect(screen.getByLabelText("Matched words").textContent).toBe("2 matched:Recruitmentinterviews");
    expect(document.querySelector(".suggestion-snippet")).toBeNull();
  });

  it("say the job is being read by meaning, and not that no one matches meanwhile", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], meaning: { status: "reading" }, needsText: false }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect((await screen.findByRole("status")).textContent).toContain("Reading the job the way a recruiter would");
    expect(screen.queryByText("No one matches yet.")).toBeNull();
  });

  it("ask for the job's text when there is none", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], needsText: true })); // an answer, not an error the browser logs
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect(await screen.findByText(/Add a description or an ad/)).toBeTruthy();
    expect(screen.queryByText("No one matches yet.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector(".count-chip")).toBeNull();
  });

  it("sort the AI's readings into tabs, with its score, reasons and gaps, and a client's past rejection", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [
        { candidateId: "cand_1", candidateName: "Nurul", currentTitle: "Platform Reliability Lead", rank: 0.5, snippet: "", cvUpdatedAt: "2026-10-03T00:00:00Z",
          scope: { fit: 88, verdict: "strong", reasons: ["Runs pipeline security gates"], gaps: ["No pen testing"], checkedAt: "2026-11-29T00:00:00Z" },
          turnedDown: { jobTitle: "Cloud Engineer", at: "2026-03-10T00:00:00Z", note: "not enough cloud" } },
        { candidateId: "cand_2", candidateName: "Daniel", currentTitle: "DevSecOps Engineer", rank: 0.9, snippet: "",
          scope: { fit: 40, verdict: "weak", reasons: ["Some container scanning"], gaps: [], checkedAt: "2026-11-29T00:00:00Z" } },
        { candidateId: "cand_3", candidateName: "Siti", currentTitle: null, rank: 0.4, snippet: "[[Vault]]" },
      ],
      dismissed: [], scopeCheck: { checked: 2, waiting: 0, failed: 0 }, needsText: false,
    }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect(await screen.findByText("Nurul")).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["AI says fits · 1", "Weak · 1", "Not checked yet · 1"]);
    expect(screen.getByRole("img", { name: "AI score 88: fits" }).textContent).toBe("88");
    expect(screen.getByText("Runs pipeline security gates")).toBeTruthy();
    expect(screen.getByText("No pen testing").textContent).toBe("Missing: No pen testing");
    expect(screen.getByText(/Rejected by this client/).textContent).toBe("Rejected by this client for Cloud Engineer · Mar 2026 (“not enough cloud”)");
    expect(screen.getByText(/Platform Reliability Lead/).textContent).toBe("Platform Reliability Lead · Updated Oct 2026");
    expect(screen.queryByText("Daniel")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Not checked yet · 1" }));
    expect(screen.getByText("Siti")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Not checked by the AI yet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Not for this job/ })).toBeNull(); // marking needs matching:create
    expect(screen.queryByRole("complementary", { name: "AI scope check" })).toBeNull();
  });

  it("add all the AI's fits to the job in one click, saying who was on it already (1.188.0)", async () => {
    const fit = (id: string, name: string, verdict: "strong" | "weak") => ({ candidateId: id, candidateName: name, currentTitle: null, rank: 0.5, snippet: "",
      scope: { fit: verdict === "strong" ? 85 : 30, verdict, reasons: [], gaps: [], checkedAt: "2026-11-29T00:00:00Z" } });
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [fit("cand_1", "Farid", "strong"), fit("cand_2", "Nurul", "strong"), fit("cand_3", "Daniel", "weak")],
      dismissed: [], scopeCheck: { checked: 3, waiting: 0, failed: 0 }, needsText: false,
    }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ added: ["cand_1"], alreadyOn: ["cand_2"], notFound: [] }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "pipeline:update"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add all 2 fits to this job" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/applications/batch", { params: { path: { jobId: "jo_1" } }, body: { candidateIds: ["cand_1", "cand_2"] } });
    expect((await screen.findByText("Added 1 · 1 was already on it")).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Add Farid to the job" }), "each can still be added on its own").toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Weak · 1" }));
    expect(screen.queryByRole("button", { name: /Add all/ }), "only the fits").toBeNull();
  });

  it("offer no Add all fits to those who may not add to the job", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [{ candidateId: "cand_1", candidateName: "Farid", currentTitle: null, rank: 0.5, snippet: "",
        scope: { fit: 85, verdict: "strong", reasons: [], gaps: [], checkedAt: "2026-11-29T00:00:00Z" } }],
      dismissed: [], scopeCheck: { checked: 1, waiting: 0, failed: 0 }, needsText: false,
    }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
    expect(await screen.findByText("Farid")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add/ })).toBeNull();
  });

  it("mark someone not for this job with why, and put them back", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({
      items: [{ candidateId: "cand_1", candidateName: "Aina", currentTitle: "Auditor", rank: 0.6, snippet: "" }],
      dismissed: [{ candidateId: "cand_9", candidateName: "Ben", currentTitle: "Audit Manager", reason: "wants Penang only", byName: "Demo", at: "2026-11-20T00:00:00Z" }],
      scopeCheck: { checked: 0, waiting: 0, failed: 0 }, needsText: false,
    }));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(undefined));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue(ok(undefined));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "matching:create"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not for this job: Aina" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Why Aina is not for this job (optional)" }), { target: { value: "  too junior " } });
    fireEvent.click(screen.getByRole("button", { name: "Mark Aina not for this job" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ jobId: "jo_1", candidateId: "cand_1", reason: "too junior" });

    fireEvent.click(screen.getByRole("tab", { name: "Not for this job · 1" }));
    expect(screen.getByText(/Marked by/).textContent).toBe("Marked by Demo · 20 Nov · “wants Penang only”");
    fireEvent.click(screen.getByRole("button", { name: "Put Ben back" }));
    await waitFor(() => { expect(del).toHaveBeenCalled(); });
    expect(del.mock.calls[0]?.[1]).toEqual({ params: { query: { jobId: "jo_1", candidateId: "cand_9" } } });
  });

  it("send the next 30, 100, 300 or 1,000 to the AI scope check, and show how far it is", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/ai-usage/status"
      ? ok({ usedPercent: 41.4, warn: false, reached: false, resetsAt: "2026-12-01T00:00:00Z", dailyReached: false, dayResetsAt: "2026-11-30T00:00:00Z", featuresReached: [] })
      : ok({ items: [{ candidateId: "cand_1", candidateName: "Aina", currentTitle: null, rank: 0.6, snippet: "" }],
        dismissed: [], scopeCheck: { checked: 1000, waiting: 0, failed: 20 }, needsText: false }))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ sent: 0, batches: 0 }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "matching:create"]} />);
    const card = await screen.findByRole("complementary", { name: "AI scope check" });
    expect(card.querySelector(".pc-progress")?.textContent).toBe("Checked: 1,00020 the AI did not answer");
    expect(await screen.findByText("This month’s AI use: 41% of the limit")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "100" })).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("radio", { name: "300" }));
    expect(screen.getByText("Next 300: about 9 min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check the next 300 with AI" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ jobId: "jo_1", count: 300 });
    expect(await screen.findByText("Everyone found so far is checked.")).toBeTruthy();
  });

  it("wait while the AI is reading, and cope with an API from before the scope check", async () => {
    vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: [{ candidateId: "cand_1", candidateName: "Aina", currentTitle: null, rank: 0.6, snippet: "" }], needsText: false }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "matching:create"]} />);
    expect(await screen.findByText("Aina")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check the next 100 with AI" })).toHaveProperty("disabled", false);
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], dismissed: [], scopeCheck: { checked: 0, waiting: 40, failed: 0 }, needsText: false }));
    renderWithClient(<PossibleCandidates jobId="jo_1" permissions={[...SEE, "matching:create"]} />);
    expect(await screen.findByText("Reading 40…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check the next 100 with AI" })).toHaveProperty("disabled", true);
  });

  it("highlight only what is marked", () => {
    renderWithClient(<p data-testid="t"><Highlighted text="no marks [[here]] and [[there]]." /></p>);
    expect(screen.getByTestId("t").innerHTML).toBe("no marks <mark>here</mark> and <mark>there</mark>.");
  });

  it("hide contact details from snippets, but keep dates", () => {
    expect(tidySnippet("Call +60 12-345 6789 or siti@maju.test • Accountant [[2018]] - 2020, 2015 - 2018 2018 - 2020"))
      .toBe("Call or · Accountant [[2018]] - 2020, 2015 - 2018 2018 - 2020");
  });
});
