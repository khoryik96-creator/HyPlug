// Replies under a note (1.305.0): read there oldest first, counted on its row
// and found by their words; one line writes the next. What is typed is never
// lost: kept while another note is read, and when the server refuses it.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { setToken } from "../auth";
import { invalidField, ok, renderWithClient, sentBody } from "../test-utils";
import { forgetPages, PageContext, useKeptPages } from "./keptPages";
import { NoteReplies } from "./NoteReplies";
import { BEN, COMPANY, FARAH, MAY, ME, noteOf, replyOf, said, serveNotes, tokenOf, typeIn } from "./repliesTestApi";
import { Timeline } from "./Timeline";

let held: { notes: Note[]; calls: unknown[] };
const reads = () => (vi.mocked(api.GET).mock.calls as unknown[][]).map(([path]) => String(path));
const open = (permissions = MAY, subjectType: "company" | "candidate" = "company") =>
  renderWithClient(<Timeline subjectType={subjectType} subjectId={COMPANY} permissions={permissions} />);
const reader = () => screen.findByRole("article", { name: "Note" });
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Reply" });
const type = (value: string) => { typeIn(box(), value); };

beforeEach(() => {
  setToken(tokenOf(ME));
  held = { notes: [noteOf("note_1", "Their HR is back on Monday")], calls: [] };
  serveNotes(held);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); sessionStorage.clear(); forgetPages(); window.location.hash = ""; });

describe("reading replies", () => {
  it("shows them under their note, oldest first, with who wrote each and when, and counts them on its row", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T10:00:00Z")); // a day of another year is shown with its year
    held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [replyOf("nrep_1", "I'll call them"),
      replyOf("nrep_2", "@Ben Tan thanks", { authorId: FARAH, authorName: "Farah Aziz", createdAt: "2026-12-03T10:00:00Z", mentions: [{ id: BEN, name: "Ben Tan" }], editedAt: "2026-12-04T10:00:00Z", editedBy: { id: FARAH, name: "Farah Aziz" } })] }),
    noteOf("note_2", "A note nobody answered")];
    open();
    await reader();
    expect(said()).toEqual(["I'll call them", "@Ben Tan thanks"]);
    const last = document.getElementById("reply-nrep_2") as HTMLElement;
    expect(last.textContent).toContain("Farah Aziz");
    expect(last.querySelector("time")?.title).toContain("Thursday 3 December 2026");
    expect(last.textContent).toContain("Edited 4 Dec by Farah");
    expect(last.querySelector("mark.mention")?.textContent).toBe("@Ben Tan");
    expect(document.querySelector("#note-note_1 .activity-replies")?.textContent).toMatch(/^2 replies · Farah, /);
    expect(document.querySelector("#note-note_2 .activity-replies")).toBeNull();
  });

  it("lists a reply to the full call kept under a call's note there too, on its row as well", async () => {
    held.notes = [noteOf("note_call", "Asks for more", { subjectType: "candidate", kind: "screening", replies: [replyOf("nrep_2", "Later", { createdAt: "2026-12-05T10:00:00Z" })] }),
      noteOf("note_full", "Hello, is this a good time?", { subjectType: "candidate", kind: "transcript", sensitive: true, replies: [replyOf("nrep_1", "Listen from the middle")] })];
    held.calls = [{ id: "scl_1", kind: "screening", noteId: "note_call", transcriptNoteId: "note_full", createdAt: "2026-12-02T09:00:00Z", calledOn: "2026-12-02", salaryRecorded: false }];
    open([...MAY, "candidates:read", "candidates.compensation:read"], "candidate");
    await waitFor(() => { expect(said()).toEqual(["Listen from the middle", "Later"]); });
    expect(document.querySelector("#note-note_call .activity-replies")?.textContent).toMatch(/^2 replies · Ben, /);
  });

  it("finds a note by what was replied under it, and by who replied", async () => {
    held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [replyOf("nrep_1", "Ask about parking", { authorId: FARAH, authorName: "Farah Aziz" })] }), noteOf("note_2", "Another note")];
    open();
    await reader();
    for (const words of ["PARKING", "farah"]) {
      fireEvent.change(screen.getByRole("searchbox", { name: "Search notes" }), { target: { value: words } });
      expect(document.getElementById("note-note_1"), words).toBeTruthy();
      expect(document.getElementById("note-note_2"), words).toBeNull();
    }
  });

  it("only reads them for a role that writes no notes: no line, no Reply, and nothing where no one replied", async () => {
    held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [replyOf("nrep_1", "I'll call them")] }), noteOf("note_2", "A note nobody answered", { createdAt: "2026-12-01T09:00:00Z" })];
    open(["notes:read"]);
    await reader();
    expect(said()).toEqual(["I'll call them"]);
    expect(screen.queryByRole("textbox", { name: "Reply" })).toBeNull();
    for (const name of ["Reply", "Send", "Edit reply", "Delete reply"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /A note nobody answered/ }));
    expect(document.querySelector(".note-replies")).toBeNull();
  });
});

describe("the reply a link opens", () => {
  const scrolled = vi.fn(function (this: Element) { return this.id; });
  beforeEach(() => { scrolled.mockClear(); Element.prototype.scrollIntoView = scrolled; });
  afterEach(() => { Reflect.deleteProperty(Element.prototype, "scrollIntoView"); });

  it("is marked and brought into view, also when it comes in after its note", async () => {
    window.location.hash = `#/companies/${COMPANY}?tab=activity&note=note_1&reply=nrep_2`;
    const first = replyOf("nrep_1", "I'll call them"), old = noteOf("note_1", "Their HR is back on Monday", { createdAt: "2026-11-02T09:00:00Z", replies: [first] });
    held.notes = [noteOf("note_2", "A newer note"), old];
    const { client } = open();
    expect((await reader()).textContent).toContain("Their HR is back on Monday");
    expect(document.querySelector(".reply.linked")).toBeNull();
    held.notes = [noteOf("note_2", "A newer note"), { ...old, replies: [first, replyOf("nrep_2", "Call me first", { createdAt: "2026-12-05T10:00:00Z" })] }];
    await client.invalidateQueries({ queryKey: ["notes"] });
    await waitFor(() => { expect(document.querySelector(".reply.linked .reply-body")?.textContent).toBe("Call me first"); });
    expect(scrolled.mock.results.at(-1)?.value).toBe("reply-nrep_2");
  });
});

describe("writing a reply", () => {
  it("sends it, shows it under the note at once and is ready for the next", async () => {
    const sent = replyOf("nrep_1", "I'll call them", { authorId: ME, authorName: "Aina Yusof" });
    const post = vi.spyOn(api, "POST").mockImplementation((() => { held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [sent] })]; return Promise.resolve(ok(sent)); }) as never);
    open();
    fireEvent.click(within(await reader()).getByRole("button", { name: "Reply" }));
    expect(document.activeElement, "Reply at the top of the note goes to the line").toBe(box());
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled, "nothing to send yet").toBe(true);
    type("  I'll call them \n");
    const before = reads().length;
    screen.getByRole("button", { name: "Send" }).focus(); // as a press does
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.submit(screen.getByRole("form", { name: "Reply to this note" })); // pressed twice
    await waitFor(() => { expect(said()).toEqual(["I'll call them"]); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/v1/notes/{noteId}/replies", expect.objectContaining({ params: { path: { noteId: "note_1" } } }));
    expect(sentBody(post)).toEqual({ body: "I'll call them" });
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(box());
    await waitFor(() => { expect(reads().slice(before)).toContain("/v1/notes"); });
    expect(said()).toEqual(["I'll call them"]);
  });

  it("shows it before the notes are read again, and leaves the cursor where they went on typing meanwhile", async () => {
    open();
    await reader();
    vi.mocked(api.GET).mockReturnValue(new Promise(() => undefined)); // read again: no answer yet
    let answer: (v: never) => void = () => undefined;
    vi.spyOn(api, "POST").mockReturnValue(new Promise((done) => { answer = done; }));
    type("I'll call them");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const note = screen.getByRole("textbox", { name: "Note" });
    note.focus();
    answer(ok(replyOf("nrep_1", "I'll call them")));
    await waitFor(() => { expect(said()).toEqual(["I'll call them"]); });
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(note);
  });

  it("waits for one on its way when its note is read again meanwhile: nothing is sent twice", async () => {
    held.notes = [noteOf("note_1", "Their HR is back"), noteOf("note_2", "Asked for two more CVs")];
    open();
    await reader();
    let answer: (v: never) => void = () => undefined;
    const post = vi.spyOn(api, "POST").mockReturnValue(new Promise((done) => { answer = done; }));
    type("I'll call them");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(box().readOnly).toBe(true); });
    fireEvent.click(screen.getByRole("button", { name: /Asked for two more/ }));
    expect(box().readOnly, "another note's line is its own").toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Their HR is back/ }));
    expect(box().value).toBe("I'll call them");
    expect(box().readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "Reply to this note" }));
    held.notes = [noteOf("note_1", "Their HR is back", { replies: [replyOf("nrep_1", "I'll call them")] }), noteOf("note_2", "Asked for two more CVs")];
    answer(ok(replyOf("nrep_1", "I'll call them")));
    await waitFor(() => { expect(said()).toEqual(["I'll call them"]); });
    await waitFor(() => { expect(box().readOnly).toBe(false); });
    expect(box().value).toBe("");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("tags a teammate with @, and offers only who may read a sensitive note", async () => {
    held.notes = [noteOf("note_1", "Their budget", { sensitive: true })];
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(replyOf("nrep_1", "@Ben Tan see this")));
    open([...MAY, "notes.sensitive:read"]);
    await reader();
    type("@");
    const names = within(await screen.findByRole("listbox", { name: "Teammates to tag" })).getAllByRole("option").map((o) => o.textContent);
    expect(names).toEqual(["Aina Yusof (you: a reminder)", "Ben Tan"]);
    type("@Farah Aziz see this");
    expect((await screen.findByRole("alert")).textContent).toBe("Farah Aziz cannot read sensitive notes: take the tag out.");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
    type("@Ben Tan see this");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(sentBody(post)).toEqual({ body: "@Ben Tan see this", mentions: [BEN] }); });
  });

  it("tags who a reply begun earlier names, sent without a word more: who that is, is read first", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(replyOf("nrep_1", "@Ben Tan see this")));
    const line = { current: null };
    renderWithClient(<NoteReplies note={noteOf("note_1", "Their budget")} permissions={MAY} canReply draft="@Ben Tan see this" onDraft={vi.fn()} box={line} />);
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
    expect(send.disabled).toBe(true);
    await waitFor(() => { expect(send.disabled).toBe(false); });
    fireEvent.click(send);
    await waitFor(() => { expect(sentBody(post)).toEqual({ body: "@Ben Tan see this", mentions: [BEN] }); });
  });

  it("brings the teammates to choose from into view: the line is often the last thing on the screen", async () => {
    const seen = vi.fn(function (this: Element, how: unknown) { return [this.getAttribute("aria-label"), how]; });
    Element.prototype.scrollIntoView = seen;
    open();
    await reader();
    type("Hello");
    expect(seen).not.toHaveBeenCalled();
    type("Hello @");
    await screen.findByRole("listbox", { name: "Teammates to tag" });
    expect(seen.mock.results.map((r) => r.value as unknown)).toEqual([["Teammates to tag", { block: "nearest" }]]);
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("keeps what was typed when it is refused, and says why", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(invalidField("body", "this note has 200 replies already: write a new note"));
    open();
    await reader();
    type("One more");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toContain("this note has 200 replies already: write a new note");
    expect(box().value).toBe("One more");
  });

  it("keeps a reply not sent yet while another note is read, says so on its row, and keeps the page", async () => {
    held.notes = [noteOf("note_1", "Their HR is back on Monday"), noteOf("note_2", "Asked for two more", { createdAt: "2026-12-01T09:00:00Z" })];
    function Kept() { return <output data-testid="kept">{useKeptPages().map((k) => k.why).join()}</output>; }
    renderWithClient(<><PageContext.Provider value={{ key: "#/companies/x", hidden: false }}><Timeline subjectType="company" subjectId={COMPANY} permissions={MAY} /></PageContext.Provider><Kept /></>);
    await reader();
    type("I'll call them");
    expect(document.querySelector(".activity-unsent"), "the note is open: its line says it").toBeNull();
    const another = () => { fireEvent.click(screen.getByRole("button", { name: /Asked for two more/ })); };
    const back = () => { fireEvent.click(screen.getByRole("button", { name: /Their HR is back/ })); };
    another();
    expect(box().value).toBe("");
    expect(document.querySelector("#note-note_1 .activity-unsent")?.textContent).toBe("Reply not sent yet");
    expect(screen.getByTestId("kept").textContent).toBe("A reply is not sent yet");
    type("Two for the same team?");
    back();
    expect(box().value, "each note's own").toBe("I'll call them");
    vi.spyOn(api, "POST").mockResolvedValue(ok(replyOf("nrep_1", "I'll call them")));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(box().value).toBe(""); });
    expect(screen.getByTestId("kept").textContent, "the other one is not sent yet").toBe("A reply is not sent yet");
    another();
    expect(box().value).toBe("Two for the same team?");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(box().value).toBe(""); });
    expect(screen.getByTestId("kept").textContent, "nothing to come back for").toBe("");
  });
});
