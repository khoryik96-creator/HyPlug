import { cleanup, fireEvent, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type ActivityEntry, type Note } from "../api/client";
import { Dashboard } from "../pages/Dashboard";
import { layOutActivity, ok, renderWithClient, sentBody } from "../test-utils";
import { describe as sentence } from "./activityText";
import { Timeline } from "./Timeline";
import { shortWhen } from "./when";

const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView"); // jsdom has none
});

const subjectId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const note: Note = {
  id: "note_01jbz6w0m0k8q9x2r3s4t5v6w7", subjectType: "candidate", subjectId, kind: "screening", body: "Strong IFRS.",
  sensitive: false, authorId: "usr_01jbz6w0m0k8q9x2r3s4t5v6w7", authorName: "Aina", createdAt: "2026-11-02T09:00:00Z", mentions: [], attendees: [], version: 1,
};
const change: ActivityEntry = {
  id: "aud_1", action: "candidate.updated", actorName: "Aina", at: "2026-11-02T10:00:00Z",
  changes: { currentTitle: { from: "Accountant", to: "Senior Accountant" } },
};

function mockReads(hiddenSensitive = 0, notes: Note[] = [note], calls: unknown[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes" ? ok({ items: notes, hiddenSensitive })
      : path === "/v1/candidates/{candidateId}/screening-calls" ? ok({ items: calls })
        : ok({ items: [change] }))) as never);
}

describe("activity sentences", () => {
  it("say what changed, and never salary amounts", () => {
    expect(sentence(change)).toBe("changed current title from Accountant to Senior Accountant");
    expect(sentence({ ...change, action: "note.attendees_changed", changes: { kind: "client_meeting", added: ["usr_b"], removed: ["usr_c", "usr_d"] } }))
      .toBe("changed who joined a client meeting (added 1, took off 2)");
    expect(sentence({ ...change, action: "note.attendees_changed", changes: { kind: "internal_interview", attendees: { from: ["usr_b", "usr_c"], to: ["usr_c", "usr_b"] } } }))
      .toBe("changed the order of who joined an internal interview");
    expect(sentence({ ...change, action: "candidate.compensation_updated", changes: { compensation: { changed: true, redacted: true } } }))
      .toBe("changed the salary details");
    expect(sentence({ ...change, action: "contact.updated", changes: { email: { changed: true, redacted: true } } })).toBe("changed email");
    expect(sentence({ ...change, action: "note.created", changes: {} })).toBeNull();
    expect(sentence({ ...change, action: "candidate.screening_call_removed", changes: { callId: "scl_1", noteId: "note_1" } }))
      .toBe("removed a screening call (its note was deleted): it no longer counts as a call");
  });

  it("never break on entries of another shape (a merge's empty list broke candidate pages)", () => {
    expect(sentence({ ...change, action: "candidate.merged", changes: { filled: null, duplicateId: "cand_2", duplicateName: "Mohd Faizal" } }))
      .toBe("merged in a duplicate record (Mohd Faizal)");
    expect(sentence({ ...change, action: "consent.kept_withdrawn", changes: { method: "careers_form" } }))
      .toContain("their consent stays withdrawn until someone confirms it with them");
    expect(sentence({ ...change, action: "candidate.merged", changes: { filled: ["email", "currentTitle"], duplicateName: "A" } }))
      .toBe("merged in a duplicate record (A), taking email, current title from it");
    expect(sentence({ ...change, action: "candidate.filled_from_cv", changes: { email: { from: null, to: "a@b.c" }, phone: { from: null, to: "1" } } }))
      .toBe("filled in from their CV: email, phone");
    expect(sentence({ ...change, action: "thing.done", changes: { a: null, b: "x", c: ["p", "q"], d: { odd: 1 } } }))
      .toBe("a: —; b: x; c: p, q; changed d");
  });

  it("tell what an employment check did", () => {
    expect(sentence({ ...change, action: "contact.employment_check_started", changes: { fileName: "Profile.pdf" } }))
      .toBe("checked their LinkedIn profile (Profile.pdf)");
    expect(sentence({ ...change, action: "contact.employment_checked", changes: { status: "read", linkedinUrl: { from: null, to: "x" } } }))
      .toBe("read their LinkedIn profile and added their LinkedIn address");
    expect(sentence({ ...change, action: "contact.employment_checked", changes: { status: "failed" } }))
      .toBe("could not read their LinkedIn profile");
  });
});

describe("timeline", () => {
  it("lists notes and changes together, newest first, and reads the newest note in full", async () => {
    mockReads(0, [{ ...note, kind: "general" }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.activity:read"]} />);
    const list = await screen.findByRole("list", { name: "Notes and changes" });
    const change = await within(list).findByText("Aina changed current title from Accountant to Senior Accountant");
    const noteRow = within(list).getByText("Strong IFRS.");
    expect(change.compareDocumentPosition(noteRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole("article", { name: "Note" })).getByText("Strong IFRS.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Add a note" })).toBeNull();
  });

  it("reads the latest screening call first, with no box of calls on top; filters by kind, searches, and reads the note chosen", async () => {
    const older = { ...note, id: "note_old", body: "RFL: restructuring\nLF: stable MNC", createdAt: "2026-10-21T09:00:00Z", authorName: "Hafiz" };
    const latest = { ...note, id: "note_new", body: "Call on 8 Nov 2026 by Aina\n\nRFL: wants regional scope\nLF: logistics, hybrid", createdAt: "2026-11-09T09:00:00Z", authorName: "Hafiz" };
    const long = { ...note, id: "note_long", kind: "general" as const, body: `Client feedback: ${"strong on hub operations. ".repeat(12)}Wants a second round.` };
    mockReads(0, [latest, long, older], [
      { id: "scl_2", calledOn: "2026-11-08", calledBy: "usr_1", calledByName: "Aina", noteId: "note_new", salaryRecorded: true, createdAt: "2026-11-09T09:00:00Z" },
      { id: "scl_1", calledOn: "2026-10-21", calledBy: "usr_2", calledByName: "Hafiz", noteId: "note_old", salaryRecorded: false, createdAt: "2026-10-21T09:00:00Z" },
    ]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.activity:read", "candidates:read"]} />);
    // No Screening calls box on top any more (the owner's ask, 24 Dec 2026): the reader starts on the latest call.
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("wants regional scope");
    expect(reader.textContent).toContain("Call on Sunday 8 November 2026"); // when it was, not when it was logged
    expect(screen.queryByRole("region", { name: /Screening calls|Salary updates/ })).toBeNull();
    expect(screen.queryByLabelText("Latest call")).toBeNull();
    expect(within(reader).queryByRole("tablist"), "no salary for this role, no full call: nothing beside its notes").toBeNull();

    const list = screen.getByRole("list", { name: "Notes and changes" });
    fireEvent.click(within(list).getByText(/Client feedback/));
    expect(screen.getByRole("article", { name: "Note" }).textContent).toContain("Wants a second round."); // all of it, not folded
    fireEvent.click(within(list).getByText(/restructuring/));
    expect(screen.getByRole("article", { name: "Note" }).textContent).toContain("stable MNC");
    expect(within(list).getByRole("button", { pressed: true }).textContent).toContain("restructuring");

    fireEvent.click(screen.getByRole("button", { name: /^Calls/ }));
    expect(within(list).queryByText(/Client feedback/)).toBeNull();
    expect(within(list).getByText(/restructuring/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: "second round" } });
    expect(within(list).getByText(/Client feedback/)).toBeTruthy();
    expect(within(list).queryByText(/restructuring/)).toBeNull();
    expect(screen.queryByText(/changed current title/)).toBeNull();
    expect(screen.getByRole("article", { name: "Note" }).textContent).toContain("Client feedback"); // the one left
  });

  it("reads an update call's salary in its Salary details tab, for who sees salaries (1.257.0, as tabs since)", async () => {
    const updated = { ...note, id: "note_upd", kind: "update_call" as const, body: "Next steps: Monday", createdAt: "2026-12-23T09:00:00Z" };
    const salarySnapshot = { currentSalary: null, expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month" }, salaryNotes: null };
    mockReads(0, [updated, note], [{ id: "scl_3", kind: "update_call", calledOn: "2026-12-23", calledBy: "usr_1", calledByName: "Aina", noteId: "note_upd", salaryRecorded: true, createdAt: "2026-12-23T09:00:00Z", salarySnapshot }]);
    const view = renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read", "candidates.compensation:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    await within(reader).findByRole("tab", { name: "Salary details" });
    expect(within(reader).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Summary", "Salary details"]);
    expect(reader.textContent).toContain("Monday"); // Summary first
    expect(reader.textContent).not.toContain("RM 11,000");
    fireEvent.click(within(reader).getByRole("tab", { name: "Salary details" }));
    expect(within(reader).getByRole("tabpanel").textContent).toMatch(/Salary updated by this call.*RM 11,000/);
    expect(reader.textContent).not.toContain("Monday");
    // Without salaries it is a call like any other: its notes, no tabs.
    view.rerender(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read"]} />);
    const plain = screen.getByRole("article", { name: "Note" });
    expect(within(plain).queryByRole("tablist")).toBeNull();
    expect(plain.textContent).toContain("Monday");
    expect(plain.textContent).not.toContain("RM 11,000");
  });

  it("keeps a call's full call under the call's note, as its Full call tab, not as a row of its own (the owner's ask, 24 Dec 2026)", async () => {
    const screening = { ...note, id: "note_scr", body: "Reason For Leaving: wants regional scope\nLooking For: logistics", createdAt: "2026-12-24T03:51:00Z" };
    const words = `Okay so tell me why you are looking. ${"We talked about the weekend and the traffic. ".repeat(12)}Relocation to Penang is fine.`;
    const full: Note = { ...note, id: "note_full", kind: "transcript", sensitive: true, body: words, createdAt: "2026-12-24T03:51:01Z" };
    const salarySnapshot = { currentSalary: null, expectedSalary: { min: "15000", max: null, currency: "MYR", period: "month" }, salaryNotes: "Okay to consider" };
    const calls = [{ id: "scl_9", calledOn: "2026-12-24", calledBy: "usr_1", calledByName: "Aina", noteId: "note_scr", transcriptNoteId: "note_full",
      salaryRecorded: true, createdAt: "2026-12-24T03:51:00Z", salarySnapshot }];
    mockReads(0, [full, screening], calls);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId}
      permissions={["notes:read", "notes.sensitive:read", "candidates:read", "candidates.compensation:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    await within(reader).findByRole("tab", { name: "Full call 🔒" });
    expect(within(reader).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Summary", "Salary details", "Full call 🔒"]);
    expect(within(reader).getByRole("tab", { selected: true }).textContent).toBe("Summary");
    const list = screen.getByRole("list", { name: "Notes and changes" });
    const rows = within(list).getAllByRole("button");
    expect(rows).toHaveLength(1); // the call; its full call is under it
    expect(rows[0]?.textContent).toContain("+ full call");
    expect(within(list).queryByText(/^Full call/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Calls/ }).textContent).toBe("Calls1");
    fireEvent.click(within(reader).getByRole("tab", { name: "Full call 🔒" }));
    expect(within(reader).getByRole("tabpanel").textContent).toContain("The whole call, as recorded");
    // The arrow keys move between the tabs.
    fireEvent.keyDown(within(reader).getByRole("tablist"), { key: "ArrowLeft" });
    expect(within(reader).getByRole("tab", { selected: true }).textContent).toBe("Salary details");
    expect(within(reader).getByRole("tabpanel").textContent).toContain("Okay to consider");
    // Searching for words only the full call has finds the call, read on its Full call tab, the fold open.
    fireEvent.change(screen.getByLabelText("Search notes"), { target: { value: "penang" } });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    const found = screen.getByRole("article", { name: "Note" });
    expect(within(found).getByRole("tab", { selected: true }).textContent).toBe("Full call 🔒");
    expect(within(found).getByRole("tabpanel").textContent).toContain("Relocation to Penang is fine.");
  });

  it("opens a link to a full call on the call it is under, at its Full call tab", async () => {
    const hash = window.location.hash;
    window.location.hash = `#/candidates/${subjectId}?note=note_full`;
    try {
      const screening = { ...note, id: "note_scr", body: "Reason For Leaving: growth" };
      const full: Note = { ...note, id: "note_full", kind: "transcript", sensitive: true, body: "Hello, is this a good time?" };
      const other = { ...note, id: "note_other", kind: "general" as const, body: "Sent the JD.", createdAt: "2026-12-30T09:00:00Z" };
      mockReads(0, [other, full, screening], [{ id: "scl_9", calledOn: "2026-11-02", calledBy: "usr_1", calledByName: "Aina", noteId: "note_scr",
        transcriptNoteId: "note_full", salaryRecorded: false, createdAt: "2026-11-02T09:00:00Z" }]);
      renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.sensitive:read"]} />);
      const tab = await screen.findByRole("tab", { name: "Full call 🔒" });
      expect(tab.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("tabpanel").textContent).toContain("Hello, is this a good time?");
      const marked = screen.getByRole("list", { name: "Notes and changes" }).querySelector(".linked");
      expect(marked?.textContent).toContain("growth"); // the call's row is the one marked
    } finally { window.location.hash = hash; }
  });

  it("keeps a call that has only a salary given on it as a row of its own, for who sees salaries", async () => {
    mockReads(0, [], [{ id: "scl_salary", kind: "update_call", calledOn: "2026-11-08", calledBy: "usr_1", calledByName: "Aina Musa", noteId: null, salaryRecorded: true,
      createdAt: "2026-11-08T10:00:00Z", salarySnapshot: { currentSalary: null, expectedSalary: null, salaryNotes: "Recorded salary discussion" } }]);
    const view = renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read", "candidates.compensation:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toMatch(/Update call.*by Aina Musa.*Call on Sunday 8 November 2026.*No notes were written on this call.*Salary updated.*Recorded salary discussion/);
    expect(within(screen.getByRole("list", { name: "Notes and changes" })).getByRole("button").textContent).toContain("Salary updated");
    view.rerender(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "candidates:read"]} />);
    expect(screen.queryByText("Recorded salary discussion")).toBeNull();
  });

  it("reads a call logged later, or by someone else, as made by its caller on its day (review of 1.136.0)", async () => {
    const logged = { ...note, id: "note_late", body: "Call on 8 Nov 2026 by Hafiz\n\nRFL: wants regional scope", authorName: "Aina Rahman", createdAt: "2026-11-09T09:00:00Z" };
    mockReads(0, [logged]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(within(reader).getByText("by Hafiz")).toBeTruthy(); // who made the call, not who logged it
    const when = reader.querySelector(".activity-reader-when");
    expect(when?.textContent).toMatch(/^Call on Sunday 8 November 2026 · logged by Aina Rahman, Monday 9 November 2026, \d/);
    // Too long for one line beside the list or on a phone: it breaks between its parts, never inside a date.
    const parts = [...(when?.querySelectorAll(".activity-when-part") ?? [])].map((p) => p.textContent);
    expect(parts[0]).toBe("Call on Sunday 8 November 2026");
    expect(parts.at(-1)).toMatch(/^Monday 9 November 2026, \d/);
    expect(within(reader).getByText("wants regional scope")).toBeTruthy();
  });

  it("brings the note chosen into view when the reader is under the list, as laid out, not by the window's width (review of 1.136.0)", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    mockReads(0, [{ ...note, id: "note_new", kind: "general", body: "Newer note" }, { ...note, id: "note_old", kind: "general", body: "Older note", createdAt: "2026-10-02T09:00:00Z" }]);
    // A wide window (no phone width), the mail pane docked beside the record: the section is narrow, so stacked.
    layOutActivity(true);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    const list = await screen.findByRole("list", { name: "Notes and changes" });
    fireEvent.click(within(list).getByText("Older note"));
    expect(scrolled).toHaveBeenCalledWith({ block: "start" });
    expect((scrolled.mock.contexts[0] as Element).className).toBe("activity-reader-wrap");

    cleanup();
    scrolled.mockClear();
    layOutActivity(false); // beside the list: nothing to scroll to
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    fireEvent.click(within(await screen.findByRole("list", { name: "Notes and changes" })).getByText("Older note"));
    expect(screen.getByRole("article", { name: "Note" }).textContent).toContain("Older note");
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("opens on a contact's latest business development or update call, among the calls", async () => {
    const contactId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7";
    const plain = { ...note, id: "note_plain", subjectType: "contact" as const, subjectId: contactId, kind: "general" as const, body: "Prefers email.", createdAt: "2026-11-10T09:00:00Z" };
    const bd = { ...note, id: "note_bd", subjectType: "contact" as const, subjectId: contactId, kind: "bd_call" as const,
      body: "Hiring needs (roles, headcount, seniority): two finance managers", createdAt: "2026-11-09T09:00:00Z" };
    mockReads(0, [plain, bd]);
    renderWithClient(<Timeline subjectType="contact" subjectId={contactId} permissions={["notes:read", "notes:create", "notes.activity:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("Business development call"); // the call, though a plain note is newer
    expect(reader.textContent).toContain("two finance managers");
    fireEvent.click(screen.getByRole("button", { name: /^Calls/ }));
    const list = screen.getByRole("list", { name: "Notes and changes" });
    expect(within(list).queryByText("Prefers email.")).toBeNull();
    // No Kind to choose on a note (the calls with their sections are written on their own pages).
    expect(within(screen.getByRole("form", { name: "Add a note" })).queryByLabelText("Kind")).toBeNull();
  });

  it("keeps a contact's client meeting among the calls (1.145.0)", async () => {
    const contactId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7";
    const plain = { ...note, id: "note_plain", subjectType: "contact" as const, subjectId: contactId, kind: "general" as const, body: "Prefers email.", createdAt: "2026-11-10T09:00:00Z" };
    const met = { ...note, id: "note_met", subjectType: "contact" as const, subjectId: contactId, kind: "client_meeting" as const,
      body: "Agenda: the finance roles for next year", createdAt: "2026-11-09T09:00:00Z" };
    mockReads(0, [plain, met]);
    renderWithClient(<Timeline subjectType="contact" subjectId={contactId} permissions={["notes:read", "notes:create", "notes.activity:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("Client meeting");
    fireEvent.click(screen.getByRole("button", { name: /^Calls/ }));
    const list = screen.getByRole("list", { name: "Notes and changes" });
    expect(within(list).queryByText("Prefers email.")).toBeNull();
    expect(within(list).getByText(/finance roles/)).toBeTruthy();
  });

  it("shows a change as one grey line, and every time short with the whole date on pointing", async () => {
    mockReads(0, [{ ...note, kind: "general" }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.activity:read"]} />);
    const line = (await screen.findByText(/changed current title/)).closest("li");
    expect(line?.className).toBe("activity-change");
    expect(within(line as HTMLElement).queryByRole("button")).toBeNull(); // nothing to open
    const time = (line as HTMLElement).querySelector("time");
    expect(time?.textContent).toBe(shortWhen(change.at)); // e.g. 2 Nov, or 2 Nov 2026 in a later year
    expect(time?.getAttribute("title")).toMatch(/^Monday 2 November 2026, /);
  });

  it("marks a note copied from JobAdder and sorts it by when it was written there", async () => {
    const copied: Note = { ...note, id: "note_01h0000000000000000000000a", kind: "general", importedFrom: "jobadder", authorName: "Daniel Lee",
      createdAt: "2023-02-01T03:00:00Z", body: "From JobAdder · Phone call · Siti Example · 1 Feb 2023\n\nCalled about a CFO role." };
    mockReads(0, [copied, { ...note, kind: "general" }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes.activity:read"]} />);
    const list = await screen.findByRole("list", { name: "Notes and changes" });
    const rows = (await within(list).findAllByRole("button")).map((b) => b.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Strong IFRS.");
    expect(rows[1]).toMatch(/^NoteFrom JobAdder · Daniel/); // the oldest, with its mark
    fireEvent.click(within(list).getAllByRole("button")[1] as HTMLElement);
    const reader = screen.getByRole("article", { name: "Note" });
    expect(within(reader).getByText("From JobAdder")).toBeTruthy();
    expect(within(reader).getByText("brought in by Daniel Lee")).toBeTruthy();
  });

  it("says how many sensitive notes are hidden", async () => {
    mockReads(2);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    expect(await screen.findByText(/2 sensitive notes are hidden for your role/)).toBeTruthy();
  });

  it("adds a note with no Kind to choose: a note, as written", async () => {
    mockReads();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes.sensitive:read"]} />);
    expect(screen.queryByLabelText("Kind")).toBeNull();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Prefers hybrid, two days in the office." } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId, kind: "general", body: "Prefers hybrid, two days in the office.", sensitive: true });
  });
});

describe("dashboard", () => {
  it("shows the open jobs as a heat map, with no numbers above it (1.197.1)", async () => {
    const counts = { applied: 2, screening: 1, submitted: 3, interview: 1, offer: 0, placed: 1 };
    const none = { applied: 0, screening: 0, submitted: 0, interview: 0, offer: 0, placed: 0 };
    const jobId = "jo_01jbz6w0m0k8q9x2r3s4t5v6w7";
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/jobs"
      ? { items: [{ jobId, stageCounts: counts, lastMovedAt: new Date(Date.now() - 9 * 86_400_000).toISOString(), waiting: 2, waitingCounts: { ...none, submitted: 2 } }] }
      : {
        openJobs: 1, stageCounts: counts, placedLast30Days: 1, movedLast7Days: 3, movedPrev7Days: 8, addedLast7Days: 5, openedLast7Days: 1,
        jobs: [{ jobId, title: "Auditor", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maybank", stageCounts: counts }],
        stuck: [],
      }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read"]} />);
    const job = (await screen.findByRole("link", { name: "Auditor" })).closest("tr") as HTMLElement;
    expect(document.querySelector(".kpis"), "the four numbers are gone").toBeNull();
    await waitFor(() => { expect(job.querySelector(".last.old")?.textContent).toMatch(/^\d+ days ago$/); });
    expect(within(job).getByText("3").className).toBe("heat h2 stall"); // 3 submitted, 2 of them waiting
    expect(within(job).getByText("2").className).toBe("heat h2");
  });

});

