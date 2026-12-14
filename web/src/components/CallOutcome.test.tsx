import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { OutcomePicker } from "./CallOutcome";
import { localDay } from "./noteDates";
import { NoteForm } from "./NoteForm";
import { NoteReader, NoteRow } from "./TimelineParts";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const tomorrow = () => localDay(1, new Date(), "Asia/Kuala_Lumpur");

const mockGets = (permissions: Permission[] = ["automations.tasks:read"], suggestion?: Schemas["CallOutcomeSuggestion"]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(permissions))
      : path === "/v1/notes/outcome-suggestions/{suggestionId}" ? ok(suggestion)
        : ok({ items: [], hiddenSensitive: 0 }))) as never);

function choices() {
  return within(screen.getByRole("group", { name: "How did it end? (optional)" })).getAllByRole("button");
}

describe("a call's outcome, in one tap (1.195.0)", () => {
  it("offers six outcomes, one at a time, taken off by tapping it again", () => {
    let value: Schemas["CallOutcome"] | null = null;
    const { rerender } = renderWithClient(<OutcomePicker value={value} onChange={(o) => { value = o; }} />);
    expect(choices().map((b) => b.textContent)).toEqual(["Interested", "Not now", "Not interested", "Call back", "No answer", "Voicemail"]);
    fireEvent.click(screen.getByRole("button", { name: "Call back" }));
    expect(value).toBe("call_back");
    rerender(<OutcomePicker value={value} onChange={(o) => { value = o; }} />);
    expect(screen.getByRole("button", { name: "Call back" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Interested" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Call back" }));
    expect(value, "optional: tapped again, none").toBeNull();
  });

  it("is reached with the keyboard: each choice is a button in the tab order, the arrow keys move between them", () => {
    const onChange = vi.fn();
    renderWithClient(<OutcomePicker value={null} onChange={onChange} />);
    const all = choices();
    for (const b of all) expect(b.tabIndex).not.toBe(-1);
    all[0]?.focus();
    fireEvent.keyDown(all[0] as HTMLElement, { key: "ArrowRight" });
    expect(document.activeElement).toBe(all[1]);
    fireEvent.keyDown(all[1] as HTMLElement, { key: "ArrowLeft" });
    fireEvent.keyDown(all[0] as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement, "round to the last").toBe(all[5]);
    expect(onChange, "moving does not choose").not.toHaveBeenCalled();
  });

  it("works with a tap on a phone's width, the choices wrapping in one group", () => {
    window.innerWidth = 390;
    window.dispatchEvent(new Event("resize"));
    const onChange = vi.fn();
    renderWithClient(<OutcomePicker value={null} onChange={onChange} />);
    const group = screen.getByRole("group", { name: "How did it end? (optional)" });
    expect(group.className).toBe("outcome-choices"); // flex, wrapping (call-outcome.css)
    fireEvent.pointerDown(screen.getByRole("button", { name: "No answer" }));
    fireEvent.click(screen.getByRole("button", { name: "No answer" }));
    expect(onChange).toHaveBeenCalledWith("no_answer");
    window.innerWidth = 1024;
  });

  it("is saved with a call's note, Call back with its day to be reminded; never on a plain note", async () => {
    mockGets();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    expect(screen.queryByRole("group", { name: "How did it end? (optional)" }), "a plain note has no outcome").toBeNull();
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.click(await screen.findByRole("button", { name: "Call back" }));
    const day = await screen.findByRole("group", { name: "Remind me on" });
    expect(screen.getByRole("status").textContent).toContain("No reminder");
    fireEvent.click(within(day).getByRole("button", { name: "Tomorrow" }));
    expect(screen.getByRole("status").textContent).toContain("Reminds you on");
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Driving, ring after lunch" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/notes", expect.anything()); });
    const sent = post.mock.calls.findIndex((c) => c[0] === "/v1/notes");
    expect(sentBody(post, sent)).toMatchObject({ kind: "call", body: "Driving, ring after lunch", outcome: "call_back", reminders: [tomorrow()] });
  });

  it("saves a call with only its outcome tapped, its name as the note; no reminder for a role without tasks", async () => {
    mockGets([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.click(await screen.findByRole("button", { name: "Call back" }));
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    const body = sentBody(post) as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "call", body: "Call back", outcome: "call_back" });
    expect(body.reminders).toBeUndefined();
  });

  it("suggests the outcome the note points to, chosen only when tapped", async () => {
    mockGets(["automations.tasks:read"], { id: "cos_1", status: "done", outcome: "interested" });
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/notes/outcome-suggestions" ? { id: "cos_1", status: "reading" } : {},
    ))) as never);
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Keen on the Finance Manager role, send the JD" } });
    const suggestion = await screen.findByRole("button", { name: "Suggested: Interested" }, { timeout: 4000 });
    expect(sentBody(post)).toEqual({ kind: "call", text: "Keen on the Finance Manager role, send the JD" });
    expect(screen.getByRole("button", { name: "Interested" }).getAttribute("aria-pressed"), "never chosen by itself").toBe("false");
    expect(post.mock.calls.some((c) => c[0] === "/v1/notes"), "nor saved").toBe(false);
    fireEvent.click(suggestion);
    expect(screen.getByRole("button", { name: "Interested" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /^Suggested/ })).toBeNull();
  });

  it("still shows the suggestion being read when a word is typed meanwhile, without asking again", async () => {
    mockGets(["automations.tasks:read"], { id: "cos_1", status: "done", outcome: "interested" });
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/notes/outcome-suggestions" ? { id: "cos_1", status: "reading" } : {},
    ))) as never);
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Keen on the Finance Manager role, send the JD" } });
    await waitFor(() => { expect(post).toHaveBeenCalled(); }, { timeout: 4000 });
    // Read on the server (asked again after a moment): one more word typed in the meantime.
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Keen on the Finance Manager role, send the JD today" } });
    expect(await screen.findByRole("button", { name: "Suggested: Interested" }, { timeout: 4000 })).toBeTruthy();
    expect(post.mock.calls.filter((c) => c[0] === "/v1/notes/outcome-suggestions")).toHaveLength(1);
  });

  it("drops the suggestion once the call is saved and the form cleared, and reads the next call afresh", async () => {
    mockGets(["automations.tasks:read"], { id: "cos_1", status: "done", outcome: "call_back" });
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/notes/outcome-suggestions" ? { id: "cos_1", status: "reading" } : {},
    ))) as never);
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Driving, asked me to ring back tomorrow" } });
    await screen.findByRole("button", { name: "Suggested: Call back" }, { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Add note" })); // saved as written, the suggestion not taken
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Note").value).toBe(""); });
    expect(screen.queryByRole("button", { name: /^Suggested/ }), "gone with the words").toBeNull();
    const asked = () => post.mock.calls.filter((c) => c[0] === "/v1/notes/outcome-suggestions").length;
    expect(asked()).toBe(1);
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Rang again, he can talk now" } });
    await waitFor(() => { expect(asked(), "the next call is read, though no more words than the last").toBe(2); }, { timeout: 4000 });
  });

  it("shows nothing when the server has nothing to suggest", async () => {
    mockGets();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ status: "none" }));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Rang about the Finance Manager role" } });
    await waitFor(() => { expect(post).toHaveBeenCalled(); }, { timeout: 4000 });
    expect(screen.queryByRole("button", { name: /^Suggested/ })).toBeNull();
  });
});

describe("a call's outcome on the timeline (1.195.0)", () => {
  const note: Schemas["Note"] = {
    id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "call", body: "Driving, ring after lunch", sensitive: false,
    authorId: "usr_1", authorName: "Aina Musa", createdAt: "2026-12-11T02:00:00Z", mentions: [], attendees: [], version: 1, outcome: "call_back",
  };

  it("is a small tag on the note in the list and when read in full", () => {
    renderWithClient(<ul><NoteRow note={note} chosen={false} linked={false} onChoose={() => undefined} /></ul>);
    expect(screen.getByText("Call back").className).toBe("outcome-tag o-call_back");
    cleanup();
    renderWithClient(<NoteReader note={note} />);
    expect(screen.getByText("Call back").className).toBe("outcome-tag o-call_back");
    cleanup();
    renderWithClient(<NoteReader note={{ ...note, outcome: undefined }} />);
    expect(screen.queryByText("Call back")).toBeNull();
  });
});
