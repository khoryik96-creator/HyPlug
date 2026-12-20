import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";
import { placeholder } from "./bolaRemindMe";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-20T03:30:00Z";
type Act = { kind: "remind_me"; label: string; candidateId: string; text: string; due: string; at?: string; done?: string };
const remind = (extra: Partial<Act> = {}): Act => ({ kind: "remind_me", label: "", candidateId: "", text: "Talk to the team about the Q1 plan", due: "2026-12-24", ...extra });
type Who = { label: string; candidateId: string; name: string };
const answer = (actions: Act[], people: Who[] = []) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question: "Remind me on Thursday at 3pm to talk to the team about the Q1 plan",
  status: "done", answer: "I can set that up for you.", error: null, people, actions, createdAt: at });

let items: unknown[] = [];
const MAY: Permission[] = ["assistant:use", "automations.tasks:update", "calendars:use"];

beforeEach(() => {
  items = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openChat(permissions: Permission[]) {
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  return screen.findByRole("dialog", { name: "Bola" });
}

const posted = (post: { mock: { calls: unknown[][] } }, path: string) =>
  post.mock.calls.filter((c) => c[0] === path).map((c) => (c[1] as { body: unknown }).body);

describe("Bola's Remind me (the owner: remind me on Thursday to talk about X)", () => {
  it("sets a task of the recruiter's own and a placeholder on their calendar at the time they said, only when pressed", async () => {
    items = [answer([remind({ at: "15:00" })])];
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path.includes("/done") ? answer([remind({ at: "15:00", done: "Reminder set · on your calendar" })]) : { id: "x" }))) as never);
    const chat = await openChat(MAY);
    expect((await within(chat).findByText(/^Remind you on/)).textContent).toMatch(/2026 at 15:00$/);
    expect(within(chat).getByText("Talk to the team about the Q1 plan")).toBeTruthy();
    const tick = within(chat).getByRole("checkbox", { name: /Also on my calendar/ });
    expect((tick as HTMLInputElement).checked).toBe(true);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(chat).getByRole("button", { name: "Set reminder" }));
    expect(await within(chat).findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    // The time said goes in the task too, so Today shows it with or without the calendar.
    expect(posted(post, "/v1/tasks")).toEqual([{ title: "15:00 Talk to the team about the Q1 plan", dueOn: "2026-12-24" }]);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // the recruiter's own clock, as the calendar shows it
    expect(posted(post, "/v1/calendar/events")).toEqual([placeholder({ text: "Talk to the team about the Q1 plan", due: "2026-12-24", at: "15:00" }, zone)]);
    await waitFor(() => { expect(post).toHaveBeenLastCalledWith("/v1/assistant/answers/{answerId}/actions/{index}/done",
      { params: { path: { answerId: "asa_1", index: 0 } }, body: { said: "Reminder set · on your calendar" } }); });
  });

  it("leaves the calendar out when unticked, or for a role without it", async () => {
    items = [answer([remind()])];
    const post = vi.spyOn(api, "POST").mockImplementation((() => Promise.resolve(ok({ id: "x" }))) as never);
    let chat = await openChat(MAY);
    fireEvent.click(await within(chat).findByRole("checkbox", { name: "Also on my calendar (all day)" }));
    fireEvent.click(within(chat).getByRole("button", { name: "Set reminder" }));
    expect(await within(chat).findByText("✓ Reminder set")).toBeTruthy();
    expect(posted(post, "/v1/calendar/events")).toEqual([]);
    cleanup();
    chat = await openChat(["assistant:use", "automations.tasks:update"]);
    await within(chat).findByRole("button", { name: "Set reminder" });
    expect(within(chat).queryByRole("checkbox")).toBeNull();
  });

  it("saves the names the card shows, never a candidate's label", async () => {
    items = [answer([remind({ text: "Call Candidate 1 about the offer" })], [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }])];
    const post = vi.spyOn(api, "POST").mockImplementation((() => Promise.resolve(ok({ id: "x" }))) as never);
    const chat = await openChat(MAY);
    expect(await within(chat).findByText("Call Dana Lim about the offer")).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Set reminder" }));
    expect(await within(chat).findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    expect(posted(post, "/v1/tasks")).toEqual([{ title: "Call Dana Lim about the offer", dueOn: "2026-12-24" }]);
    expect(posted(post, "/v1/calendar/events")).toEqual([expect.objectContaining({ title: "Call Dana Lim about the offer", allDay: true })]);
  });

  it("keeps the reminder when the calendar refuses it, and says so; a role without tasks cannot set one", async () => {
    items = [answer([remind()])];
    vi.spyOn(api, "POST").mockImplementation(((path: string) => path === "/v1/calendar/events" ? Promise.reject(new Error("Outlook is down")) : Promise.resolve(ok({ id: "x" }))) as never);
    let chat = await openChat(MAY);
    fireEvent.click(await within(chat).findByRole("button", { name: "Set reminder" }));
    expect(await within(chat).findByText("✓ Reminder set · it could not go on your calendar")).toBeTruthy();
    cleanup();
    chat = await openChat(["assistant:use"]);
    expect(await within(chat).findByText("Your role cannot set reminders.")).toBeTruthy();
  });
});

describe("placeholder", () => {
  it("is 30 minutes at the time said, in the recruiter's zone", () => {
    expect(placeholder({ text: "Talk to the team", due: "2026-12-24", at: "15:00" }, "Asia/Kuala_Lumpur")).toEqual({
      title: "Talk to the team", startsAt: "2026-12-24T07:00:00.000Z", endsAt: "2026-12-24T07:30:00.000Z", timeZone: "Asia/Kuala_Lumpur",
      allDay: false, teams: false, attendees: [], notes: "A reminder Bola set for you." });
  });

  it("is the whole day in the recruiter's zone when no time was said", () => {
    expect(placeholder({ text: "Call the client", due: "2026-12-24" }, "Asia/Kuala_Lumpur")).toEqual(expect.objectContaining({
      allDay: true, startsAt: "2026-12-23T16:00:00.000Z", endsAt: "2026-12-24T16:00:00.000Z", timeZone: "Asia/Kuala_Lumpur" }));
  });
});
