import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../test-utils";
import { Bola } from "./Bola";

const ALLOWED: Permission[] = ["assistant:use", "notes:read", "pipeline:read", "candidates:read", "jobs:read"];
const CANDIDATE = "#/candidates/cand_01dana", JOB = "#/jobs/jo_01auditor";
const HISTORY = {
  since: "2026-09-14T02:00:00Z", read: { notes: 1, calls: 0, replies: 0, interviews: 0, stageMoves: 1, clientComments: 0, tasks: 0 }, readText: "1 note, 1 stage move",
  moves: [{ candidateName: "Dana Lim", jobTitle: "Finance Manager", companyName: "Maju Foods Bhd", fromStage: "screening", toStage: "submitted", at: "2026-12-10T03:00:00Z" }],
  lastContact: null, nextInterview: null, clientAnswers: [], tasks: [],
};

async function chatOn(hash: string, enabled = true) {
  window.location.hash = hash;
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/assistant" ? ok({ enabled, usedPercent: 10 })
    : path === "/v1/assistant/catch-up" ? ok(HISTORY) : ok({ items: [] }))) as never);
  renderWithClient(<Bola permissions={ALLOWED} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog");
  await within(chat).findByText(enabled ? "Ready · drop a record or ask" : /No AI · open/);
  return { chat, get };
}
const queued = { id: "ask_1", people: [], actions: [], subjectType: "chat", subjectId: "me", kind: "question", question: "q", status: "done", answer: "At interview.", error: null, model: "m", read: null, createdAt: "2026-12-13T02:00:00Z", answeredAt: null };
const type = (chat: HTMLElement, words: string) => {
  const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
  fireEvent.change(box, { target: { value: words } });
  fireEvent.keyDown(box, { key: "Enter" });
};

beforeEach(() => { window.location.hash = ""; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

describe("Bola does what the AI assistant tab did (1.268.0)", () => {
  it("catches up on the candidate open, or asks for the gaps, in one press", async () => {
    const { chat } = await chatOn(CANDIDATE);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(queued));
    const quick = within(chat).getByRole("group", { name: "About this candidate" });
    fireEvent.click(within(quick).getByRole("button", { name: "Catch me up" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toMatchObject({ subjectType: "chat", question: "Catch me up on this candidate", candidateId: "cand_01dana" });
    await waitFor(() => { expect(within(quick).getByRole<HTMLButtonElement>("button", { name: "Gaps and red flags" }).disabled).toBe(false); });
    fireEvent.click(within(quick).getByRole("button", { name: "Gaps and red flags" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toMatchObject({ question: expect.stringContaining("gaps and red flags") as string, candidateId: "cand_01dana" });
  });

  it("follows the page: a job's own words on a job, and nothing where there is no candidate or job", async () => {
    const { chat } = await chatOn("#/today");
    expect(within(chat).queryByRole("button", { name: "Catch me up" })).toBeNull();
    act(() => { window.location.hash = JOB; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(queued));
    const quick = await within(chat).findByRole("group", { name: "About this job" });
    fireEvent.click(within(quick).getByRole("button", { name: "Gaps to ask the client" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ question: expect.stringContaining("ask the client") as string, onScreen: { type: "job", id: "jo_01auditor" } });
  });

  it("without the AI, catches up from the record itself, pressed or typed", async () => {
    const { chat, get } = await chatOn(CANDIDATE, false);
    const post = vi.spyOn(api, "POST");
    expect(within(chat).queryByRole("button", { name: "Gaps and red flags" }), "that one needs the AI").toBeNull();
    fireEvent.click(within(chat).getByRole("button", { name: "Catch me up" }));
    const card = await within(chat).findByRole("article", { name: "Catch me up" });
    expect((await within(card).findByRole("region", { name: "Where things stand" })).textContent).toContain("Finance Manager at Maju Foods Bhd: Submitted since 10 Dec 2026");
    expect(get).toHaveBeenCalledWith("/v1/assistant/catch-up", { params: { query: { subjectType: "candidate", subjectId: "cand_01dana" } } });
    type(chat, "bring me up to speed");
    await waitFor(() => { expect(within(chat).getAllByRole("article", { name: "Catch me up" })).toHaveLength(2); });
    expect(post).not.toHaveBeenCalled();
  });

  it("does the same when this month's AI allowance is used", async () => {
    const { chat } = await chatOn(JOB);
    vi.spyOn(api, "POST").mockResolvedValue(failure("ASSISTANT_LIMIT_REACHED", "Your company has used this month's AI allowance.", undefined, 429));
    type(chat, "catch me up");
    expect(await within(chat).findByText(/used this month's AI allowance/)).toBeTruthy();
    expect(await within(chat).findByRole("article", { name: "Catch me up" })).toBeTruthy();
    expect(within(chat).getAllByText("catch me up", { selector: ".you" }), "asked once").toHaveLength(1);
    type(chat, "is this job hard to fill?"); // not asked to be caught up: only why
    await waitFor(() => { expect(within(chat).getAllByText(/used this month's AI allowance/)).toHaveLength(2); });
    expect([...chat.querySelectorAll(".bola-turn")].map((t) => [t.querySelector(".you")?.textContent, t.querySelectorAll("article").length])).toEqual([["catch me up", 1], ["is this job hard to fill?", 0]]);
    expect(within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola").value).toBe("");
  });
});
