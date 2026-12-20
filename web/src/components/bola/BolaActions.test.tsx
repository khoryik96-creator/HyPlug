import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-18T03:30:00Z";
const people = [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }, { label: "Candidate 2", candidateId: "can_arif", name: "Arif Rahman" }];
type Act = { kind: "note" | "remind" | "move"; label: string; candidateId: string; text: string; due?: string; stage?: string; job?: string };
const answer = (actions: Act[]) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question: "What next?", status: "done",
  answer: "Candidate 1 is ready for the client.", error: null, people, actions, createdAt: at });

let items: unknown[] = [];
let apps: unknown[] = [];

beforeEach(() => {
  items = []; apps = [];
  localStorage.clear();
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
  it("adds the note only when pressed, with the candidate's name in it, and remembers it was done", async () => {
    items = [answer([{ kind: "note", label: "Add note", candidateId: "can_dana", text: "Candidate 1 is keen on hybrid work." }])];
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "not_1" }));
    const chat = await openChat(["assistant:use", "notes:create"]);
    expect(await within(chat).findByText("Dana Lim is keen on hybrid work.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(chat).getByRole("button", { name: "Add note" }));
    expect(await within(chat).findByText("✓ Note added")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/notes", expect.anything());
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId: "can_dana", body: "Dana Lim is keen on hybrid work." });
    cleanup();
    const again = await openChat(["assistant:use", "notes:create"]);
    expect(await within(again).findByText("✓ Note added")).toBeTruthy();
    expect(within(again).queryByRole("button", { name: "Add note" })).toBeNull();
  });

  it("sets a reminder for the day Bola named", async () => {
    items = [answer([{ kind: "remind", label: "Set reminder", candidateId: "can_arif", text: "Call Candidate 2 about the offer.", due: "2026-12-24" }])];
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "not_2" }));
    const chat = await openChat(["assistant:use", "notes:create"]);
    expect(await within(chat).findByText(/Remind you on .*24.* about/)).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Set reminder" }));
    await within(chat).findByText("✓ Reminder set");
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId: "can_arif", body: "Call Arif Rahman about the offer.", reminders: ["2026-12-24"] });
  });

  it("moves to the job's own stage of that kind on the job named, sending the version it read", async () => {
    apps = [{ id: "app_fm", jobId: "job_fm", jobTitle: "Finance Manager", jobStatus: "open", version: 4, stage: "screening", step: "st_ph" },
      { id: "app_old", jobId: "job_x", jobTitle: "Finance Analyst", jobStatus: "closed", version: 1, stage: "screening" }];
    items = [answer([{ kind: "move", label: "Move", candidateId: "can_dana", text: "", stage: "Interview", job: "Finance Manager" }])];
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
    items = [answer([{ kind: "move", label: "Move", candidateId: "can_dana", text: "", stage: "Screening" }])];
    const post = vi.spyOn(api, "POST");
    const chat = await openChat(["assistant:use", "pipeline:read", "pipeline:update"]);
    fireEvent.click(await within(chat).findByRole("button", { name: "Move" }));
    expect((await within(chat).findByRole("alert")).textContent).toContain("Dana Lim is on more than one open job");
    expect(post).not.toHaveBeenCalled();
  });

  it("shows no button to a role that may not do it", async () => {
    items = [answer([{ kind: "note", label: "Add note", candidateId: "can_dana", text: "Keen." }, { kind: "move", label: "Move", candidateId: "can_dana", text: "", stage: "Offer" }])];
    const chat = await openChat(["assistant:use"]);
    expect(await within(chat).findByText("Your role cannot add notes.")).toBeTruthy();
    expect(within(chat).getByText("Your role cannot move candidates.")).toBeTruthy();
    await waitFor(() => { expect(within(chat).queryByRole("button", { name: "Add note" })).toBeNull(); });
  });
});
