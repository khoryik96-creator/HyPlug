import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";
import { placeholder, reminderNote } from "./bolaRemindMe";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-20T03:30:00Z";
type Act = { kind: "remind_me" | "remind"; label: string; candidateId: string; text: string; due: string; at?: string; done?: string; onCalendar?: boolean };
const remind = (extra: Partial<Act> = {}): Act => ({ kind: "remind_me", label: "", candidateId: "", text: "Talk to the team about the Q1 plan", due: "2026-12-24", ...extra });
const DANA = { label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" };
const ofDana = (extra: Partial<Act> = {}): Act => remind({ kind: "remind", label: "Candidate 1", candidateId: "can_dana", text: "Chase for documents", ...extra });
const answer = (actions: Act[], people = [DANA]) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question: "Remind me on Thursday at 3pm",
  status: "done", answer: "I can set that up for you.", error: null, people, actions, createdAt: at });

const EVENTS = "/v1/assistant/answers/{answerId}/actions/{index}/calendar", TASKS = "/v1/tasks", NOTES = "/v1/notes", DONE = "/v1/assistant/answers/{answerId}/actions/{index}/done";
const MAY: Permission[] = ["assistant:use", "automations.tasks:update", "automations.tasks:read", "notes:create", "calendars:use"];
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; // the recruiter's own clock, as the calendar shows it

let act: Act; // the offer as the server keeps it
let onCalendar: unknown[]; // the placeholders on the calendar: one an offer, as the server keeps it
let calendarUp: boolean;
let lost: boolean; // the calendar's answers never arrive
let post: MockInstance<typeof api.POST>;

beforeEach(() => {
  calendarUp = true;
  lost = false;
  onCalendar = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [answer([act])] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
  post = vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { said: string; onCalendar?: boolean; noteId?: string; event?: unknown } }) => {
    if (path === NOTES) return Promise.resolve(ok({ id: "note_1" }));
    if (path === EVENTS) {
      if (!calendarUp) return Promise.resolve(failure("INTERNAL", "The calendar is not answering.", undefined, 500));
      if (onCalendar.length === 0) onCalendar.push(init.body.event);
      act = { ...act, done: act.done ?? "Reminder set", onCalendar: true };
      return lost ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(ok(answer([act])));
    }
    if (path !== DONE) return Promise.resolve(ok({ id: "x" }));
    act = { ...act, done: init.body.said, onCalendar: init.body.onCalendar };
    return Promise.resolve(ok(answer([act])));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The chat with this offer in it, opened afresh (as after a reload). */
async function openChat(permissions: Permission[] = MAY) {
  cleanup();
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = within(await screen.findByRole("dialog", { name: "Bola" }));
  await chat.findByText(/^Remind you on/);
  return chat;
}
const posted = (path: string) => post.mock.calls.filter((c) => c[0] === path).map((c) => (c[1] as unknown as { body: unknown }).body);
const paths = () => post.mock.calls.map((c) => c[0]);

describe("a reminder Bola sets always goes on the calendar too (the owner)", () => {
  it("sets a task of the recruiter's own, then its placeholder at the time they said, only when pressed", async () => {
    act = remind({ at: "15:00" });
    const chat = await openChat();
    expect(chat.getByText(/^Remind you on/).textContent).toMatch(/2026 at 15:00$/);
    expect(chat.getByText("Talk to the team about the Q1 plan")).toBeTruthy();
    expect(chat.getByText("Goes on your calendar too, for 30 minutes.")).toBeTruthy();
    expect(chat.queryByRole("checkbox"), "no tickbox to turn it off").toBeNull();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    // The time said goes in the task too, so Today shows it with or without the calendar.
    expect(posted(TASKS)).toEqual([{ title: "15:00 Talk to the team about the Q1 plan", dueOn: "2026-12-24" }]);
    expect(posted(EVENTS)).toEqual([{ event: placeholder({ text: "Talk to the team about the Q1 plan", due: "2026-12-24", at: "15:00" }, zone) }]);
    expect(paths(), "marked done as soon as it is set, before the calendar is tried; the server marks the rest").toEqual([TASKS, DONE, EVENTS]);
    expect(posted(DONE)).toEqual([{ said: "Reminder set", onCalendar: false }]);
  });

  it("does the same for a reminder about a candidate, keeping its time and naming them", async () => {
    act = ofDana({ at: "15:00" });
    const chat = await openChat();
    expect(chat.getByText(/^Remind you on/).textContent).toMatch(/2026 at 15:00 about Dana Lim$/);
    expect(chat.queryByRole("checkbox")).toBeNull();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    expect(posted(NOTES)).toEqual([{ subjectType: "candidate", subjectId: "can_dana", body: "📅 24 Dec 2026 15:00 Chase for documents", reminders: ["2026-12-24"] }]);
    expect(posted(TASKS), "the note makes its own task").toEqual([]);
    // With the note, which it leaves the calendar with (also when the candidate is deleted for good).
    expect(posted(EVENTS)).toEqual([{ noteId: "note_1", event: placeholder({ text: "Chase for documents", due: "2026-12-24", at: "15:00" }, zone, { candidateId: "can_dana", name: "Dana Lim" }) }]);
    expect(posted(DONE)).toEqual([{ said: "Reminder set", onCalendar: false, noteId: "note_1" }]);
  });

  it("is all day, as free, when no time was said, and says so before", async () => {
    act = ofDana({ text: "Call Candidate 1 about the offer" });
    const chat = await openChat();
    expect(chat.getByText("Goes on your calendar too, all day (you still show as free).")).toBeTruthy();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    await chat.findByText("✓ Reminder set · on your calendar");
    expect(posted(NOTES), "the note is only its words, as before").toEqual([expect.objectContaining({ body: "Call Dana Lim about the offer" })]);
    expect(onCalendar).toEqual([expect.objectContaining({ title: "Call Dana Lim about the offer", allDay: true, free: true })]);
  });

  it("saves the names the card shows, never a candidate's label", async () => {
    act = remind({ text: "Call Candidate 1 about the offer" });
    const chat = await openChat();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    await chat.findByText("✓ Reminder set · on your calendar");
    expect(posted(TASKS)).toEqual([{ title: "Call Dana Lim about the offer", dueOn: "2026-12-24" }]);
    expect(onCalendar).toEqual([expect.objectContaining({ title: "Call Dana Lim about the offer", allDay: true })]);
  });

  it.each([["their own", () => remind({ at: "15:00" })], ["a candidate's", () => ofDana({ at: "15:00" })]])(
    "sets %s reminder alone, with no word of the calendar, for a role without it", async (_, offer) => {
      act = offer();
      const chat = await openChat(MAY.filter((p) => p !== "calendars:use"));
      expect(chat.queryByText(/calendar/)).toBeNull();
      fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
      expect(await chat.findByText("✓ Reminder set")).toBeTruthy();
      await waitFor(() => { expect(posted(DONE)).toEqual([{ said: "Reminder set", ...(act.kind === "remind" ? { noteId: "note_1" } : {}) }]); });
      expect(posted(EVENTS)).toEqual([]);
      expect(chat.queryByText(/calendar/)).toBeNull();
      expect(chat.queryByRole("alert")).toBeNull();
      expect(chat.queryByRole("button", { name: "Add to calendar" })).toBeNull();
    });

  it.each([["their own", () => remind({ at: "15:00" }), TASKS], ["a candidate's", () => ofDana({ at: "15:00" }), NOTES]])(
    "keeps %s reminder when the calendar fails, and Add to calendar tries only that, also after a reload", async (_, offer, makes) => {
      act = offer();
      calendarUp = false;
      let chat = await openChat();
      fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
      expect(await chat.findByText("It could not go on your calendar.")).toBeTruthy();
      expect(chat.getByText("✓ Reminder set")).toBeTruthy();
      expect(chat.queryByRole("button", { name: "Set reminder" })).toBeNull();

      chat = await openChat(); // reloaded: set, and never offered again
      expect(chat.getByText("✓ Reminder set")).toBeTruthy();
      expect(chat.queryByRole("button", { name: "Set reminder" })).toBeNull();
      fireEvent.click(chat.getByRole("button", { name: "Add to calendar" }));
      expect((await chat.findByRole("alert")).textContent, "it says why when it fails again").toContain("The calendar is not answering.");

      calendarUp = true;
      fireEvent.click(chat.getByRole("button", { name: "Add to calendar" }));
      expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
      expect(chat.queryByRole("button", { name: "Add to calendar" })).toBeNull();
      expect(chat.queryByRole("alert")).toBeNull();
      expect(posted(makes), "one reminder").toHaveLength(1);
      expect(posted(EVENTS), "the press, and Add to calendar twice").toHaveLength(3);
      expect((await openChat()).getByText("✓ Reminder set · on your calendar"), "and after a reload").toBeTruthy();
    });

  it("never makes a second placeholder, nor says it is missing, when the calendar's answer is lost", async () => {
    act = ofDana({ at: "15:00" });
    lost = true;
    let chat = await openChat();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    for (const reloaded of [false, true]) { // the server put it there: the card asks it, and says so
      if (reloaded) chat = await openChat();
      expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
      expect(chat.queryByText("It could not go on your calendar.")).toBeNull();
      expect(chat.queryByRole("button", { name: "Add to calendar" })).toBeNull();
      expect(chat.queryByRole("alert")).toBeNull();
    }
    expect(onCalendar).toHaveLength(1);
  });

  it("makes no second one from a card that still offers to add it, nor shows an error for one that is there", async () => {
    act = remind({ at: "15:00", done: "Reminder set", onCalendar: false });
    const chat = await openChat();
    lost = true;
    fireEvent.click(chat.getByRole("button", { name: "Add to calendar" }));
    expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    expect(chat.queryByRole("alert")).toBeNull();
    expect(onCalendar).toHaveLength(1);
  });

  it("still has one when another device already added it", async () => {
    act = remind({ at: "15:00", done: "Reminder set", onCalendar: false });
    const chat = await openChat();
    act = { ...act, onCalendar: true }; // added elsewhere since this card was drawn
    onCalendar.push("the other device's");
    fireEvent.click(chat.getByRole("button", { name: "Add to calendar" }));
    expect(await chat.findByText("✓ Reminder set · on your calendar")).toBeTruthy();
    expect(onCalendar).toEqual(["the other device's"]);
    expect(posted(DONE), "one mark, the server's").toEqual([]);
  });

  it("makes one of each however fast it is pressed", async () => {
    act = remind({ at: "15:00" });
    calendarUp = false;
    const chat = await openChat();
    const button = chat.getByRole("button", { name: "Set reminder" });
    fireEvent.click(button);
    fireEvent.click(button);
    const add = await chat.findByRole("button", { name: "Add to calendar" });
    expect([posted(TASKS).length, posted(EVENTS).length]).toEqual([1, 1]);
    calendarUp = true;
    fireEvent.click(add);
    fireEvent.click(add);
    await chat.findByText("✓ Reminder set · on your calendar");
    expect([posted(TASKS).length, posted(EVENTS).length]).toEqual([1, 2]);
  });

  it("puts nothing on the calendar when the reminder itself could not be set", async () => {
    act = ofDana();
    post.mockImplementation((() => Promise.resolve(failure("NOT_FOUND", "Candidate not found.", undefined, 404))) as never);
    const chat = await openChat();
    fireEvent.click(chat.getByRole("button", { name: "Set reminder" }));
    expect((await chat.findByRole("alert")).textContent).toContain("Candidate not found.");
    expect(paths()).toEqual([NOTES]);
    expect(chat.getByRole("button", { name: "Set reminder" }), "to try again").toBeTruthy();
  });

  it("offers no button to a role that is given no tasks", async () => {
    act = remind();
    const chat = await openChat(["assistant:use", "calendars:use"]);
    expect(chat.getByText("Your role cannot set reminders.")).toBeTruthy();
    expect(chat.queryByRole("button", { name: "Set reminder" })).toBeNull();
    expect(chat.queryByText(/calendar/)).toBeNull();
  });
});

describe("placeholder", () => {
  it("is 30 minutes at the time said, in the recruiter's zone", () => {
    expect(placeholder({ text: "Talk to the team", due: "2026-12-24", at: "15:00" }, "Asia/Kuala_Lumpur")).toEqual({
      title: "Talk to the team", startsAt: "2026-12-24T07:00:00.000Z", endsAt: "2026-12-24T07:30:00.000Z", timeZone: "Asia/Kuala_Lumpur",
      allDay: false, free: false, teams: false, attendees: [], notes: "A reminder Bola set for you." });
  });

  it("is the whole day in the recruiter's zone, shown as free, when no time was said", () => {
    expect(placeholder({ text: "Call the client", due: "2026-12-24" }, "Asia/Kuala_Lumpur")).toEqual(expect.objectContaining({
      allDay: true, free: true, startsAt: "2026-12-23T16:00:00.000Z", endsAt: "2026-12-24T16:00:00.000Z", timeZone: "Asia/Kuala_Lumpur" }));
  });

  it("names the candidate once, and links back to them in HyPlug", () => {
    const dana = { candidateId: "can_dana", name: "Dana Lim" };
    const made = placeholder({ text: "Chase for documents", due: "2026-12-24" }, zone, dana);
    expect(made.title).toBe("Dana Lim: Chase for documents");
    expect(made.notes).toBe(`A reminder Bola set for you.\nDana Lim: ${window.location.origin}/#/candidates/can_dana`);
    expect(placeholder({ text: "Call Dana Lim about the offer", due: "2026-12-24" }, zone, dana).title).toBe("Call Dana Lim about the offer");
    const long = placeholder({ text: "x".repeat(300), due: "2026-12-24" }, zone, dana).title;
    expect(long).toHaveLength(200);
    expect(long.startsWith("Dana Lim: x")).toBe(true);
  });
});

describe("reminderNote", () => {
  it("has its day and time before its words, as /date writes a day; without a time, only its words", () => {
    expect(reminderNote({ text: "Chase for documents", due: "2026-12-24", at: "15:00" })).toBe("📅 24 Dec 2026 15:00 Chase for documents");
    expect(reminderNote({ text: "Chase for documents", due: "2026-12-24" })).toBe("Chase for documents");
  });
});
