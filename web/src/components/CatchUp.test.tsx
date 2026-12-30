import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { PlainCatchUp } from "./CatchUp";
import { CATCH_UP_PARTS, plainParts } from "./catchUpParts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOW = Date.parse("2026-12-13T02:00:00Z");
const ALL = { notes: true, pipeline: true };
const job = { candidateName: "Farid Hassan", jobTitle: "Finance Manager", companyName: "Maju Foods Bhd" };
const plain = (over: Partial<Schemas["AssistantCatchUp"]> = {}): Schemas["AssistantCatchUp"] => ({
  since: "2026-09-14T02:00:00Z",
  read: { notes: 1, calls: 1, replies: 0, interviews: 1, stageMoves: 2, clientComments: 0, tasks: 2 },
  readText: "1 note, 1 call, 1 interview, 2 stage moves, 2 open tasks",
  moves: [{ ...job, fromStage: "screening", toStage: "submitted", at: "2026-12-10T03:00:00Z" }],
  lastContact: { kind: "screening", at: "2026-12-11T03:00:00Z" },
  nextInterview: { ...job, title: "First interview", startsAt: "2026-12-16T02:00:00Z" },
  clientAnswers: [],
  tasks: [{ title: "Chase the client", dueOn: "2026-12-12", overdue: true }, { title: "Prepare the candidate", dueOn: "2026-12-15", overdue: false }],
  ...over,
});
const read = (data = plain()) => vi.spyOn(api, "GET").mockResolvedValue(ok(data));

describe("Catch me up without the AI (1.189.0)", () => {
  it("fills the four parts from the record", async () => {
    const get = read();
    renderWithClient(<PlainCatchUp subjectType="candidate" subjectId="cand_1" sees={ALL} />);
    const card = await screen.findByRole("article", { name: "Catch me up" });
    await within(card).findByText("Read: 1 note, 1 call, 1 interview, 2 stage moves, 2 open tasks (the last 90 days; nothing sensitive)");
    expect(get).toHaveBeenCalledWith("/v1/assistant/catch-up", { params: { query: { subjectType: "candidate", subjectId: "cand_1" } } });
    expect(within(card).getByText("From the record, without the AI")).toBeTruthy();
    const part = (name: string) => within(card).getByRole("region", { name }).textContent;
    expect(within(card).getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual([...CATCH_UP_PARTS]);
    expect(part("Where things stand")).toContain("Finance Manager at Maju Foods Bhd: Submitted since 10 Dec 2026");
    expect(part("Where things stand")).toContain("Last contact: Screening, 11 Dec 2026");
    expect(part("Who we are waiting on")).toContain("The client, on Finance Manager at Maju Foods Bhd");
    expect(part("Who we are waiting on")).toContain("The interview: First interview");
    expect(part("Risks")).toContain("Overdue: Chase the client (due 12 Dec 2026)");
    expect(part("Next step")).toContain("Chase the client (due 12 Dec 2026)");
  });

  it("shows two lines that read the same, each once, and says nothing of notes to one who may not read them", async () => {
    const same = { title: "Chase the client", dueOn: "2026-12-12", overdue: true };
    read(plain({ lastContact: null, tasks: [same, same] }));
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderWithClient(<PlainCatchUp subjectType="job" subjectId="job_1" sees={{ notes: false, pipeline: true }} />);
    const card = await screen.findByRole("article", { name: "Catch me up" });
    const risks = await within(card).findByRole("region", { name: "Risks" });
    expect(within(risks).getAllByText("Overdue: Chase the client (due 12 Dec 2026)")).toHaveLength(2);
    expect(risks.textContent).not.toContain("No note or call");
    expect(within(card).getByRole("region", { name: "Where things stand" }).textContent).toContain("Farid Hassan, Finance Manager: Submitted since");
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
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
