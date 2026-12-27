import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { invalidField, layOutActivity, ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { NoteForm } from "./NoteForm";
import { Timeline } from "./Timeline";

const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  if (scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView"); // jsdom has none
});

const subjectId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const team = [
  { id: "usr_aida", name: "Aida Rahman", seesSensitive: true },
  { id: "usr_ben", name: "Ben Tan", seesSensitive: false },
];

function mockTeam(people = team) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes/mentionable" ? ok({ items: people }) : path === "/v1/me" ? ok(testMe([])) : ok({ items: [], hiddenSensitive: 0 }))) as never);
}

/** The note box, focused (the teammates are asked for then). */
function noteBox() {
  const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
  fireEvent.focus(box);
  return box;
}

/** Types into the note as a person would: the text, with the caret at its end. */
function type(box: HTMLTextAreaElement, text: string) {
  fireEvent.change(box, { target: { value: text } });
  box.setSelectionRange(text.length, text.length);
  fireEvent.select(box);
}

const options = (list: HTMLElement) => within(list).getAllByRole("option").map((o) => o.textContent);

it("adds one note for two presses in the same moment, and another once the first is in (1.253.18)", async () => {
  mockTeam();
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
  renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} canSensitive canSpeak={false} />);
  const form = screen.getByRole<HTMLFormElement>("form", { name: "Add a note" });
  type(noteBox(), "Called: keen, wants a hybrid role.");
  act(() => { fireEvent.submit(form); fireEvent.submit(form); });
  await waitFor(() => { expect(noteBox().value).toBe(""); });
  expect(post).toHaveBeenCalledTimes(1);
  type(noteBox(), "Called again.");
  await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add note" }).disabled).toBe(false); });
  fireEvent.submit(form);
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
});

it("is one line beside a CV, growing once written in, and tells whether it holds words not saved", async () => {
  mockTeam();
  vi.spyOn(api, "POST").mockResolvedValue(ok({}));
  const told = vi.fn();
  renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} compact canSensitive canSpeak={false} onDraft={told} />);
  expect([noteBox().rows, noteBox().placeholder]).toEqual([1, "Write a note"]);
  expect(screen.queryByRole("checkbox", { name: /Sensitive/ }), "only once there is a note").toBeNull();
  type(noteBox(), "Rang, no answer");
  expect(noteBox().rows).toBe(3);
  expect(screen.getByRole("checkbox", { name: /Sensitive/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => { expect(noteBox().value).toBe(""); });
  expect(told.mock.calls).toEqual([[false], [true], [false]]);
});

describe("tagging a teammate with @", () => {
  it("offers yourself too, as a reminder (1.129.0)", async () => {
    mockTeam([...team, { id: testMe([]).user.id, name: "Demo", seesSensitive: true }]);
    renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} canSensitive canSpeak={false} />);
    const box = noteBox();
    type(box, "Call back on Monday @de");
    const list = await screen.findByRole("listbox", { name: "Teammates to tag" });
    expect(await within(list).findByText(/\(you: a reminder\)/)).toBeTruthy();
  });

  it("lists teammates when @ is typed, puts the chosen name in, and tells who is tagged when saved", async () => {
    const get = mockTeam();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} canSensitive canSpeak={false} />);
    const box = noteBox();
    expect(box.placeholder).toBe("Type @ to tag a teammate"); // /date: only for roles that see tasks
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/notes/mentionable", { params: { query: { subjectType: "candidate", subjectId } } }); });

    type(box, "Please call her, @");
    expect(options(await screen.findByRole("listbox", { name: "Teammates to tag" }))).toEqual(["Aida Rahman", "Ben Tan"]);
    type(box, "Please call her, @be");
    expect(options(screen.getByRole("listbox", { name: "Teammates to tag" }))).toEqual(["Ben Tan"]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("Please call her, @Ben Tan ");
    expect(screen.queryByRole("listbox")).toBeNull(); // chosen: Enter makes a new line again
    expect(screen.getByText(/^Tagged: Ben Tan\. They are told in their bell/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ subjectType: "candidate", subjectId, kind: "general", body: "Please call her, @Ben Tan ", sensitive: false, mentions: ["usr_ben"] });
  });

  it("moves with the arrows, picks with a click, closes with Escape, and sends no tags when there are none", async () => {
    mockTeam();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="contact" subjectId="cont_1" canSensitive={false} canSpeak={false} />);
    const box = noteBox();
    type(box, "@");
    const list = await screen.findByRole("listbox", { name: "Teammates to tag" });
    expect(box.getAttribute("aria-activedescendant")).toBe(within(list).getAllByRole("option")[0]?.id);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(within(list).getByRole("option", { name: "Ben Tan" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();

    type(box, "@ok, ask @");
    fireEvent.mouseDown(within(await screen.findByRole("listbox")).getByText("Aida Rahman"));
    expect(box.value).toBe("@ok, ask @Aida Rahman ");
    type(box, "ask Aida later"); // the tag taken out
    expect(screen.queryByText(/^Tagged:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ subjectType: "contact", subjectId: "cont_1", kind: "general", body: "ask Aida later", sensitive: false });
  });

  it("with Sensitive ticked, offers only those who may read it, and will not save a tag someone cannot read", async () => {
    mockTeam();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} canSensitive canSpeak={false} />);
    const box = noteBox();
    type(box, "For @Ben Tan to see");
    await screen.findByText(/^Tagged: Ben Tan\./);
    fireEvent.click(screen.getByRole("checkbox", { name: /Sensitive/ }));
    expect(screen.getByRole("alert").textContent).toBe("Ben Tan cannot read sensitive notes: untick Sensitive or take the tag out.");
    expect(screen.getByRole("button", { name: "Add note" })).toHaveProperty("disabled", true);

    type(box, "For @");
    expect(options(await screen.findByRole("listbox"))).toEqual(["Aida Rahman"]);
    expect(post).not.toHaveBeenCalled();
  });

  it("says why the server would not tag someone", async () => {
    mockTeam();
    vi.spyOn(api, "POST").mockResolvedValue(invalidField("mentions", "Ben Tan cannot see this candidate"));
    renderWithClient(<NoteForm subjectType="candidate" subjectId={subjectId} canSensitive={false} canSpeak={false} />);
    const box = noteBox();
    type(box, "Hi @Ben Tan");
    await screen.findByText(/^Tagged: Ben Tan\./);
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Ben Tan cannot see this candidate");
  });
});

describe("a note with tags", () => {
  const note: Note = {
    id: "note_tagged", subjectType: "candidate", subjectId, kind: "general", sensitive: false, authorId: "usr_ben", authorName: "Ben Tan",
    body: `@Aida Rahman please call her back. ${"Strong on hub operations and wants a regional role. ".repeat(6)}`,
    createdAt: "2026-11-02T09:00:00Z", mentions: [{ id: "usr_aida", name: "Aida Rahman" }], attendees: [], version: 1,
  };

  const serve = (notes: Note[]) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/notes"
    ? ok({ items: notes, hiddenSensitive: 0 }) : ok({ items: [] }))) as never);

  it("shows who is tagged, and opens the note the bell links to", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    window.location.hash = `#/candidates/${subjectId}?tab=activity&note=note_tagged`;
    serve([{ ...note, id: "note_other", body: "Newer note", mentions: [], createdAt: "2026-11-03T09:00:00Z" }, note]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    // Read in full beside the list, though a newer note is above it, its tags marked.
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(within(reader).getByText("@Aida Rahman", { selector: "mark.mention" })).toBeTruthy();
    expect(reader.textContent).toContain("wants a regional role. Strong"); // all of it
    const row = document.getElementById("note-note_tagged");
    expect(row?.className).toBe("activity-note linked");
    await waitFor(() => { expect(scrolled).toHaveBeenCalledWith({ block: "center" }); });
    expect(scrolled.mock.contexts[0]).toBe(row); // its row, beside the reader
    expect(screen.getByText("Newer note").closest("li")?.className).toBe("activity-note");
  });

  it("on a phone, or beside a docked pane, brings the linked note's reader into view (it is under the list)", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    layOutActivity(true); // stacked as laid out, whatever the window's width (review of 1.136.0)
    window.location.hash = `#/candidates/${subjectId}?tab=activity&note=note_tagged`;
    serve([note]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    await waitFor(() => { expect(scrolled).toHaveBeenCalledWith({ block: "start" }); });
    expect((scrolled.mock.contexts[0] as Element).className).toBe("activity-reader-wrap");
  });

  it("keeps the tags on a call note in the reader, and names each note's writer in the list", async () => {
    window.location.hash = "";
    serve([{ ...note, id: "note_call", kind: "call", body: "Q: Next step?\nA: @Aida Rahman to send the offer." }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(within(reader).getByText("@Aida Rahman", { selector: "mark.mention" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Notes and changes" });
    expect(within(list).getByText("· Ben")).toBeTruthy(); // a search for "Ben" finds what it shows
  });
});
