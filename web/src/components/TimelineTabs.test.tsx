// The tabs over a record's notes and activity (1.307.0): calls first and opened on, everything together last.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type ActivityEntry, api, type Note } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { Timeline } from "./Timeline";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

const subjectId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7";
const note = (id: string, kind: Note["kind"], body: string, day: number): Note => ({
  id, subjectType: "contact", subjectId, kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina", mentions: [], attendees: [], version: 1,
  createdAt: `2026-11-${String(day).padStart(2, "0")}T09:00:00Z`,
});
const CALL = note("note_call", "bd_call", "Hiring needs: two finance managers", 2), PLAIN = note("note_plain", "general", "Prefers email.", 5);
const CHECK = note("note_check", "reference", "Would hire again.", 3);
const change: ActivityEntry = { id: "aud_1", action: "contact.updated", actorName: "Aina", at: "2026-11-09T10:00:00Z", changes: { title: { from: "HR", to: "Head of HR" } } };

/** What the record holds; it may change while a test runs. */
function hold(notes: Note[], changes: ActivityEntry[] = [change]) {
  const held = { notes };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes" ? ok({ items: held.notes, hiddenSensitive: 0 }) : path === "/v1/settings/fields" ? ok(testFieldSettings())
      : ok({ items: path === "/v1/activity" ? changes : [] }))) as never);
  return held;
}
const show = () => renderWithClient(<Timeline subjectType="contact" subjectId={subjectId}
  permissions={["notes:read", "notes:create", "notes:update", "notes.any:update", "notes.activity:read"]} />);
const tabs = () => within(screen.getByRole("group", { name: "Show" })).getAllByRole("button");
const open = () => tabs().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
const press = (name: RegExp) => { fireEvent.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name })); };
const rows = () => within(screen.getByRole("list", { name: "Notes and changes" })).getAllByRole("listitem").map((li) => li.textContent);
const search = (value: string) => { fireEvent.change(screen.getByLabelText("Search notes"), { target: { value } }); };

describe("the tab it opens on", () => {
  it("is Calls, though a note and a change are newer; All stands last", async () => {
    hold([PLAIN, CHECK, CALL]);
    show();
    await screen.findByRole("group", { name: "Show" });
    expect(tabs().map((b) => b.textContent)).toEqual(["Calls1", "Reference checks1", "Notes1", "Changes1", "All4"]);
    expect(open()).toEqual(["Calls1"]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("two finance managers");
    press(/^All/);
    expect(rows()).toHaveLength(4);
  });

  it.each<[string, Note[], string]>([
    ["the reference checks", [PLAIN, CHECK], "Reference checks1"], ["the notes", [PLAIN], "Notes1"], ["the changes", [], "Changes1"],
  ])("is %s where there is nothing before them", async (_, notes, tab) => {
    hold(notes);
    show();
    await screen.findByRole("group", { name: "Show" });
    expect(open()).toEqual([tab]);
  });

  it("shows nothing until the notes are in: it does not start on the changes and jump", async () => {
    let answer: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/notes" ? new Promise((r) => { answer = r; })
      : Promise.resolve(ok({ items: path === "/v1/activity" ? [change] : [] }))) as never);
    const { client } = show();
    await waitFor(() => { expect(client.getQueryData(activityKey("contact", subjectId))).toBeTruthy(); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); }); // the change is in, and drawn if it were to be
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
    expect(screen.queryByText("Nothing yet."), "not known yet").toBeNull();
    answer(ok({ items: [CALL], hiddenSensitive: 0 }));
    await screen.findByRole("group", { name: "Show" });
    expect(open()).toEqual(["Calls1"]);
  });

  it("says so when there is nothing at all", async () => {
    hold([], []);
    show();
    expect(await screen.findByText("Nothing yet.")).toBeTruthy();
  });

  it("is the one with the note a link names (the bell's)", async () => {
    window.location.hash = `#/contacts/${subjectId}?tab=activity&note=${PLAIN.id}`;
    hold([PLAIN, CALL]);
    show();
    await screen.findByRole("group", { name: "Show" });
    expect(open()).toEqual(["Notes1"]);
    expect(within(screen.getByRole("article", { name: "Note" })).getByText("Prefers email.")).toBeTruthy();
  });
});

describe("while it is open", () => {
  it("stays where it is when a colleague adds a call, and leaves a tab that lost its last note", async () => {
    const held = hold([PLAIN]);
    const { client } = show();
    await screen.findByRole("group", { name: "Show" });
    held.notes = [PLAIN, CALL];
    await client.invalidateQueries({ queryKey: notesKey("contact", subjectId) });
    await waitFor(() => { expect(tabs()[0]?.textContent).toBe("Calls1"); });
    expect(open()).toEqual(["Notes1"]);
    held.notes = [CALL];
    await client.invalidateQueries({ queryKey: notesKey("contact", subjectId) });
    await waitFor(() => { expect(open()).toEqual(["Calls1"]); });
  });

  it("searches everything, unless a tab was pressed", async () => {
    hold([PLAIN, CALL]);
    show();
    await screen.findByRole("group", { name: "Show" });
    search("email");
    expect(open()).toEqual(["All3"]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Prefers email.");
    search("");
    expect(open()).toEqual(["Calls1"]);
    press(/^Calls/);
    search("email");
    expect(open()).toEqual(["Calls1"]);
    expect(rows()).toEqual(["Nothing matches “email”."]);
  });

  const write = (held: { notes: Note[] }, body: string) => {
    const added = note(`note_new${String(held.notes.length)}`, "general", body, 11 + held.notes.length);
    vi.spyOn(api, "POST").mockImplementation((() => { held.notes = [added, ...held.notes]; return Promise.resolve(ok(added)); }) as never);
    const form = screen.getByRole("form", { name: "Add a note" });
    fireEvent.change(within(form).getByLabelText("Note"), { target: { value: body } });
    fireEvent.click(within(form).getByRole("button", { name: "Add note" }));
  };

  it("shows a note just written, on its own tab; under All it stays there", async () => {
    const held = hold([CALL]);
    show();
    await screen.findByRole("group", { name: "Show" });
    press(/^Calls/);
    write(held, "Wants the shortlist on Friday");
    await waitFor(() => { expect(open()).toEqual(["Notes1"]); });
    expect(rows()[0]).toContain("Wants the shortlist on Friday");

    press(/^All/);
    write(held, "And a second one on Monday");
    await waitFor(() => { expect(rows()[0]).toContain("And a second one on Monday"); });
    expect(open()).toEqual(["All4"]);
  });

  it("keeps a call being edited in the reader while a note just written shows in the list", async () => {
    const held = hold([CALL]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const editor = await screen.findByRole("form", { name: "Edit the business development call" });
    const box = within(editor).getAllByRole("textbox")[0] as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Three finance managers now" } });
    write(held, "Wants the shortlist on Friday");
    await waitFor(() => { expect(open()).toEqual(["Notes1"]); });
    expect(rows()[0]).toContain("Wants the shortlist on Friday");
    expect(box.isConnected, "what was typed in it stays").toBe(true);
    expect(box.value).toBe("Three finance managers now");
  });

  it("keeps the newest note's edit when another comes in", async () => {
    const held = hold([PLAIN], []);
    const { client } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const box = within(await screen.findByRole("article", { name: "Note" })).getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
    fireEvent.change(box, { target: { value: "Prefers WhatsApp." } });
    held.notes = [note("note_theirs", "general", "Called back.", 20), PLAIN];
    await client.invalidateQueries({ queryKey: notesKey("contact", subjectId) });
    await waitFor(() => { expect(rows()).toHaveLength(2); });
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe("Prefers WhatsApp.");
    fireEvent.click(within(screen.getByRole("article", { name: "Note" })).getByRole("button", { name: "Cancel" }));
    expect(within(await screen.findByRole("article", { name: "Note" })).getByText("Prefers email."), "still the note they were at").toBeTruthy();
  });

  it("keeps an edit in the reader whatever the list shows, and asks before another note takes its place", async () => {
    hold([PLAIN, CALL]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const editor = await screen.findByRole("form", { name: "Edit the business development call" });
    const box = within(editor).getAllByRole("textbox")[0] as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Three finance managers now" } });
    press(/^Notes/);
    search("nothing like it");
    expect(box.isConnected, "not in the list, still being edited").toBe(true);
    search("");
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const other = () => { fireEvent.click(within(screen.getByRole("list", { name: "Notes and changes" })).getByRole("button", { name: /Prefers email/ })); };
    other();
    expect(ask).toHaveBeenCalledOnce();
    expect(box.value, "No: it stays").toBe("Three finance managers now");
    expect(box.isConnected).toBe(true);
    other();
    expect(within(screen.getByRole("article", { name: "Note" })).getByText("Prefers email.")).toBeTruthy();
    expect(box.isConnected).toBe(false);
  });
});
