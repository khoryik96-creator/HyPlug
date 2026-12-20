import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { Assistant } from "./Assistant";
import { CATCH_UP_PARTS, plainParts } from "./catchUpParts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  try { window.localStorage.clear(); } catch { /* not there */ }
});

const NOW = Date.parse("2026-12-13T02:00:00Z");
const ALL = { notes: true, pipeline: true };
const on: Schemas["AssistantStatus"] = { enabled: true, usedTokens: 1, monthlyTokens: 2, usedPercent: 50 };
const answer = (over: Partial<Schemas["AssistantAnswer"]>): Schemas["AssistantAnswer"] => ({
  id: "ask_1", people: [], actions: [], subjectType: "candidate", subjectId: "cand_1", kind: "catch_up", question: null, status: "done", answer: null,
  error: null, model: "m", read: null, createdAt: "2026-12-13T02:00:00Z", answeredAt: null, ...over,
});
const job = { candidateName: "Farid Hassan", jobTitle: "Finance Manager", companyName: "Maju Foods Bhd" };
const plain = (over: Partial<Schemas["AssistantCatchUp"]> = {}): Schemas["AssistantCatchUp"] => ({
  since: "2026-09-14T02:00:00Z",
  read: { notes: 1, calls: 1, interviews: 1, stageMoves: 2, clientComments: 0, tasks: 2 },
  readText: "1 note, 1 call, 1 interview, 2 stage moves, 2 open tasks",
  moves: [{ ...job, fromStage: "screening", toStage: "submitted", at: "2026-12-10T03:00:00Z" }],
  lastContact: { kind: "screening", at: "2026-12-11T03:00:00Z" },
  nextInterview: { ...job, title: "First interview", startsAt: "2026-12-16T02:00:00Z" },
  clientAnswers: [],
  tasks: [{ title: "Chase the client", dueOn: "2026-12-12", overdue: true }, { title: "Prepare the candidate", dueOn: "2026-12-15", overdue: false }],
  ...over,
});
const reads = (status: Schemas["AssistantStatus"], items: Schemas["AssistantAnswer"][], data = plain()) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok(status));
    if (path === "/v1/assistant/catch-up") return Promise.resolve(ok(data));
    if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items: [] }));
    return Promise.resolve(ok({ items }));
  }) as never);
const USE = ["assistant:use", "pipeline:read"] as const;

const FOUR = `**Where things stand**
- Submitted to the client on 10 Dec.

**Who we are waiting on**
- The client, for feedback.

**Risks**
- None seen.

**Next step**
- Chase the client today.`;

describe("Catch me up (1.189.0)", () => {
  it("takes the place of Summary on a candidate and on a job, and is asked of the AI", async () => {
    for (const subjectType of ["candidate", "job"] as const) {
      reads(on, []);
      const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer({ status: "queued" })));
      renderWithClient(<Assistant subjectType={subjectType} subjectId="x_1" permissions={[...USE]} />);
      fireEvent.click(await screen.findByRole("button", { name: "Catch me up" }));
      expect(screen.queryByRole("button", { name: "Summary" }), subjectType).toBeNull();
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      expect(sentBody(post)).toEqual({ subjectType, subjectId: "x_1", kind: "catch_up" });
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("shows the AI's four parts and what it read", async () => {
    reads(on, [answer({ answer: FOUR, read: "6 notes, 2 calls, 1 interview, 4 stage moves" })]);
    renderWithClient(<Assistant subjectType="candidate" subjectId="cand_1" permissions={[...USE]} />);
    const card = await screen.findByRole("article", { name: "Catch me up" });
    expect([...card.querySelectorAll(".prose-heading")].map((h) => h.textContent)).toEqual([...CATCH_UP_PARTS]);
    expect(card.textContent).toContain("Read: 6 notes, 2 calls, 1 interview, 4 stage moves (the last 90 days; nothing sensitive)");
  });

  it("with the AI off, fills the four parts from the record, without the AI", async () => {
    const get = reads({ ...on, enabled: false }, []);
    const post = vi.spyOn(api, "POST");
    renderWithClient(<Assistant subjectType="candidate" subjectId="cand_1" permissions={[...USE]} />);
    expect(await screen.findByText(/no AI provider is set up/)).toBeTruthy();
    expect(get.mock.calls.some((call) => (call as unknown[])[0] === "/v1/assistant/catch-up"), "read only when asked").toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Catch me up" }));
    const card = await screen.findByRole("article", { name: "Catch me up" });
    await within(card).findByText(/Read: 1 note, 1 call/);
    expect(get).toHaveBeenCalledWith("/v1/assistant/catch-up", { params: { query: { subjectType: "candidate", subjectId: "cand_1" } } });
    expect(post).not.toHaveBeenCalled();
    expect(within(card).getByText("From the record, without the AI")).toBeTruthy();
    const part = (name: string) => within(card).getByRole("region", { name }).textContent;
    expect(part("Where things stand")).toContain("Finance Manager at Maju Foods Bhd: Submitted since 10 Dec 2026");
    expect(part("Where things stand")).toContain("Last contact: Screening, 11 Dec 2026");
    expect(part("Who we are waiting on")).toContain("The client, on Finance Manager at Maju Foods Bhd");
    expect(part("Who we are waiting on")).toContain("The interview: First interview");
    expect(part("Risks")).toContain("Overdue: Chase the client (due 12 Dec 2026)");
    expect(part("Next step")).toContain("Chase the client (due 12 Dec 2026)");
  });

  it("from the record when this month's AI allowance is used", async () => {
    reads(on, []);
    vi.spyOn(api, "POST").mockResolvedValue(failure("ASSISTANT_LIMIT_REACHED", "Your company has used this month's AI allowance.", undefined, 429));
    renderWithClient(<Assistant subjectType="job" subjectId="job_1" permissions={[...USE]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Catch me up" }));
    expect(await screen.findByText(/used this month's AI allowance/)).toBeTruthy();
    const card = await screen.findByRole("article", { name: "Catch me up" });
    expect(within(card).getByRole("region", { name: "Where things stand" }).textContent).toContain("Farid Hassan, Finance Manager: Submitted since");
  });
});

describe("Catch me up's parts without the AI", () => {
  it("says so when the record has nothing to say", () => {
    const empty = plain({ moves: [], lastContact: null, nextInterview: null, tasks: [], readText: "nothing" });
    expect(plainParts(empty, "candidate", ALL, NOW)).toEqual([
      ["No stage move or contact in the last 90 days"], ["Nobody, from what was read"],
      ["No note or call in the last 90 days"], ["No open task or reminder: add one for what comes next"],
    ]);
  });

  it("names the job on a candidate and the candidate on a job, and counts the quiet as a risk", () => {
    const quiet = plain({
      lastContact: { kind: "call", at: "2026-11-23T02:00:00Z" }, tasks: [],
      clientAnswers: [{ ...job, decision: "rejected", at: "2026-12-01T02:00:00Z" }],
      moves: [{ ...job, fromStage: "interview", toStage: "offer", at: "2026-12-05T02:00:00Z" }],
    });
    const [stand, waiting, risks] = plainParts(quiet, "job", ALL, NOW);
    expect(stand).toContain("The client turned down Farid Hassan, Finance Manager, 1 Dec 2026");
    expect(waiting).toContain("The candidate, on the offer for Farid Hassan, Finance Manager (since 5 Dec 2026)");
    expect(risks).toEqual(["No note or call for 20 days", "The client turned down Farid Hassan, Finance Manager"]);
    expect(plainParts(quiet, "candidate", ALL, NOW)[0]?.[0]).toBe("Finance Manager at Maju Foods Bhd: Offer since 5 Dec 2026");
  });

  it("says how the last call ended (1.195.0)", () => {
    const called = plain({ moves: [], clientAnswers: [], lastContact: { kind: "call", outcome: "call_back", at: "2026-12-11T02:00:00Z" } });
    expect(plainParts(called, "candidate", ALL, NOW)[0]).toContain("Last contact: Call (Call back), 11 Dec 2026");
  });

  it("never calls no note or call a risk to one who may not read notes", () => {
    const empty = plain({ moves: [], lastContact: null, nextInterview: null, tasks: [], readText: "nothing" });
    const [stand, , risks] = plainParts(empty, "job", { notes: false, pipeline: true }, NOW);
    expect(risks).toEqual(["None seen"]);
    expect(stand).toEqual(["Nothing you may see from the last 90 days"]);
  });
});

describe("Catch me up without the AI, on the page", () => {
  it("shows two lines that read the same, each once, and says nothing of notes to one who may not read them", async () => {
    const same = { title: "Chase the client", dueOn: "2026-12-12", overdue: true };
    reads({ ...on, enabled: false }, [], plain({ lastContact: null, tasks: [same, same] }));
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderWithClient(<Assistant subjectType="job" subjectId="job_1" permissions={[...USE]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Catch me up" }));
    const card = await screen.findByRole("article", { name: "Catch me up" });
    const risks = await within(card).findByRole("region", { name: "Risks" });
    expect(within(risks).getAllByText("Overdue: Chase the client (due 12 Dec 2026)")).toHaveLength(2);
    expect(risks.textContent).not.toContain("No note or call");
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
  });
});
