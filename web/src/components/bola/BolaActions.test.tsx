import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-18T03:30:00Z";
const people = [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }, { label: "Candidate 2", candidateId: "can_arif", name: "Arif Rahman" }];
type Act = { kind: "note" | "remind" | "move"; label: string; candidateId: string; text: string; due?: string; stage?: string; job?: string; done?: string };
const answer = (actions: Act[]) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question: "What next?", status: "done",
  answer: "Candidate 1 is ready for the client.", error: null, people, actions, createdAt: at });

let items: unknown[] = [];
let apps: unknown[] = [];

beforeEach(() => {
  items = []; apps = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] }));
    if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items: apps }));
    if (path === "/v1/jobs/{jobId}/stages") return Promise.resolve(ok({ jobId: "job_fm", version: 2, source: "custom",
      steps: [{ key: "st_ph", label: "Phone screen", stage: "screening", category: "screening" }, { key: "st_1", label: "1st interview", stage: "interview", category: "interview" }] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openChat(permissions: Permission[]) {
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  return screen.findByRole("dialog", { name: "Bola" });
}

describe("Bola offers and the recruiter confirms", () => {
  it("adds the note only when pressed, with the candidate's name in it, and marks it done on the answer", async () => {
    items = [answer([{ kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Candidate 1 is keen on hybrid work." }])];
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/notes" ? { id: "not_1" }
      : answer([{ kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Candidate 1 is keen on hybrid work.", done: "Note added" }])))) as never);
    const chat = await openChat(["assistant:use", "notes:create"]);
    expect(await within(chat).findByText("Dana Lim is keen on hybrid work.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    const button = within(chat).getByRole("button", { name: "Add note" });
    fireEvent.click(button);
    fireEvent.click(button); // pressed twice, fast: one note
    expect(await within(chat).findByText("✓ Note added")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/notes", expect.anything());
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId: "can_dana", body: "Dana Lim is keen on hybrid work." });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(post).toHaveBeenLastCalledWith("/v1/assistant/answers/{answerId}/actions/{index}/done",
      { params: { path: { answerId: "asa_1", index: 0 } }, body: { said: "Note added" } });
  });

  it("shows an offer done on any device as done, with nothing to press", async () => {
    items = [answer([{ kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Keen.", done: "Note added" }])];
    const chat = await openChat(["assistant:use", "notes:create"]);
    expect(await within(chat).findByText("✓ Note added")).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Add note" })).toBeNull();
  });

  it("sets a reminder for the day Bola named (its calendar placeholder: BolaRemindMe.test.tsx)", async () => {
    items = [answer([{ kind: "remind", label: "Candidate 2", candidateId: "can_arif", text: "Call Candidate 2 about the offer.", due: "2026-12-24" }])];
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "not_2" }));
    const chat = await openChat(["assistant:use", "notes:create", "automations.tasks:read"]);
    expect(await within(chat).findByText(/Remind you on .*24.* about/)).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Set reminder" }));
    await within(chat).findByText("✓ Reminder set");
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId: "can_arif", body: "Call Arif Rahman about the offer.", reminders: ["2026-12-24"] });
  });

  it("moves to the job's own stage of that kind on the job named, sending the version it read", async () => {
    apps = [{ id: "app_fm", jobId: "job_fm", jobTitle: "Finance Manager", jobStatus: "open", version: 4, stage: "screening", step: "st_ph" },
      { id: "app_old", jobId: "job_x", jobTitle: "Finance Analyst", jobStatus: "closed", version: 1, stage: "screening" }];
    items = [answer([{ kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Interview", job: "Finance Manager" }])];
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "app_fm" }));
    const chat = await openChat(["assistant:use", "pipeline:read", "pipeline:update"]);
    fireEvent.click(await within(chat).findByRole("button", { name: "Move" }));
    await within(chat).findByText("✓ Moved to 1st interview on Finance Manager");
    expect(post).toHaveBeenCalledWith("/v1/applications/{applicationId}/move", expect.objectContaining({ params: { path: { applicationId: "app_fm" } } }));
    expect(sentBody(post)).toEqual({ version: 4, stage: "interview", step: "st_1" });
  });

  it("says so, and moves nothing, when it cannot tell which job", async () => {
    apps = [{ id: "a1", jobId: "j1", jobTitle: "Buyer", jobStatus: "open", version: 1, stage: "applied" },
      { id: "a2", jobId: "j2", jobTitle: "Planner", jobStatus: "open", version: 1, stage: "applied" }];
    items = [answer([{ kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Screening" }])];
    const post = vi.spyOn(api, "POST");
    const chat = await openChat(["assistant:use", "pipeline:read", "pipeline:update"]);
    fireEvent.click(await within(chat).findByRole("button", { name: "Move" }));
    expect((await within(chat).findByRole("alert")).textContent).toContain("Dana Lim is on more than one open job");
    expect(post).not.toHaveBeenCalled();
  });

  it("names each button by what it does, never by the candidate's label", async () => {
    items = [answer([{ kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Keen." },
      { kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Interview" }])];
    const chat = await openChat(["assistant:use", "notes:create", "pipeline:read", "pipeline:update"]);
    expect(await within(chat).findByRole("button", { name: "Add note" })).toBeTruthy();
    expect(within(chat).getByRole("button", { name: "Move" })).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Candidate 1" })).toBeNull();
  });

  it("never moves to Offer or Placed, which ask for the offer's terms or the placement report first", async () => {
    apps = [{ id: "app_fm", jobId: "job_fm", jobTitle: "Finance Manager", jobStatus: "open", version: 4, stage: "interview", step: "st_1" }];
    items = [answer([{ kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Offer" },
      { kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Placed" }])];
    const post = vi.spyOn(api, "POST");
    const chat = await openChat(["assistant:use", "pipeline:read", "pipeline:update"]);
    const [toOffer, toPlaced] = await within(chat).findAllByRole("button", { name: "Move" });
    fireEvent.click(toOffer as HTMLElement);
    expect((await within(chat).findByRole("alert")).textContent).toContain("Moving to Offer asks for the offered salary and terms first. Move Dana Lim from their page.");
    fireEvent.click(toPlaced as HTMLElement);
    await waitFor(() => { expect(within(chat).getAllByRole("alert").map((a) => a.textContent).join()).toContain("Moving to Placed asks for the placement report first."); });
    expect(post).not.toHaveBeenCalled();
  });

  it("shows no reminder button to a role that is given no tasks (the server would refuse it)", async () => {
    items = [answer([{ kind: "remind", label: "Candidate 2", candidateId: "can_arif", text: "Chase.", due: "2026-12-24" }])];
    const chat = await openChat(["assistant:use", "notes:create"]);
    expect(await within(chat).findByText("Your role cannot set reminders.")).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Set reminder" })).toBeNull();
  });

  it("shows no button to a role that may not do it", async () => {
    items = [answer([{ kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Keen." }, { kind: "move", label: "Candidate 1", candidateId: "can_dana", text: "", stage: "Offer" }])];
    const chat = await openChat(["assistant:use"]);
    expect(await within(chat).findByText("Your role cannot add notes.")).toBeTruthy();
    expect(within(chat).getByText("Your role cannot move candidates.")).toBeTruthy();
    await waitFor(() => { expect(within(chat).queryByRole("button", { name: "Add note" })).toBeNull(); });
  });
});
