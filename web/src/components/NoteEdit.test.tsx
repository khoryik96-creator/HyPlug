// Editing a saved activity (1.156.0): Edit on the note in the reader opens the
// form it was written with, pre-filled; Save changes it in place (its date
// and kind stay, so the counts do too); a 409 says someone else changed it;
// an edited note says who edited it and when. The new-call draft is never
// touched by an edit.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { notesKey } from "../api/keys";
import { setToken } from "../auth";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { readCallDraft, writeCallDraft } from "./callDraft";
import { SOMEONE_ELSE_CHANGED } from "./noteEditing";
import { Timeline } from "./Timeline";

const ME = "usr_01aina0000000000000000000a";
const BEN = "usr_01team00000000000000000001";
const FARAH = "usr_01team00000000000000000004";
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const TEAM = [{ id: ME, name: "Aina Zulkifli", seesSensitive: true }, { id: BEN, name: "Ben Lee", seesSensitive: true }, { id: FARAH, name: "Farah Aziz", seesSensitive: true }];
const candidateId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const contactId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7";
const WRITE: Permission[] = ["notes:read", "notes:create"];

function noteOf(over: Partial<Note>): Note {
  return { id: "note_01upd", subjectType: "candidate", subjectId: candidateId, kind: "general", body: "x", sensitive: false,
    authorId: ME, authorName: "Aina Zulkifli", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 1, ...over };
}

function serve(notes: Note[], calls: unknown[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [...notes], hiddenSensitive: 0 } : path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/notes/mentionable" ? { items: TEAM } : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: calls } : { items: [] },
  ))) as never);
}

async function openEditor() {
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
  return reader;
}

beforeEach(() => { setToken(tokenOf(ME)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe("editing a call", () => {
  it("opens an update call in its sections, pre-filled, and saves it in place, the new-call draft left alone", async () => {
    const call = noteOf({ kind: "update_call", body: "Interviews and offers elsewhere: Final round at a bank on Friday\nNext steps: Call back on Monday\n\nAsked about Penang" });
    serve([call]);
    const draft = { answers: { next_steps: "A new call, not saved yet" }, other: "", spoken: "", sensitive: false, call: null, waits: null };
    writeCallDraft("candidate.update_call", candidateId, draft);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...call, version: 2 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the update call" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Interviews and offers elsewhere").value).toBe("Final round at a bank on Friday");
    expect(form.contains(document.activeElement), "the keyboard lands in the call's first section").toBe(true);
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Next steps").value).toBe("Call back on Monday");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Asked about Penang");

    fireEvent.change(within(form).getByLabelText("Next steps"), { target: { value: "Call back on Tuesday" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(patch).toHaveBeenCalledWith("/v1/notes/{noteId}", expect.objectContaining({ params: { path: { noteId: call.id } } }));
    expect(sentBody(patch)).toEqual({ version: 1,
      body: "Interviews and offers elsewhere: Final round at a bank on Friday\nNext steps: Call back on Tuesday\n\nAsked about Penang" });
    await waitFor(() => { expect(within(reader).queryByRole("form")).toBeNull(); });
    expect(readCallDraft("candidate.update_call", candidateId), "the new call's draft is as it was").toMatchObject(draft);
  });

  it("edits a client meeting's colleagues who joined, pre-filled, and saves only what changed", async () => {
    const meeting = noteOf({ subjectType: "contact", subjectId: contactId, kind: "client_meeting", body: "Agenda: next year's hiring plan",
      attendees: [{ id: BEN, name: "Ben Lee" }] });
    serve([meeting]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(meeting));
    renderWithClient(<Timeline subjectType="contact" subjectId={contactId} permissions={WRITE} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the client meeting" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Agenda").value).toBe("next year's hiring plan");
    fireEvent.click(within(form).getByRole("button", { name: "Remove Ben Lee" }));
    const picker = within(form).getByRole("combobox", { name: "Colleagues who joined" });
    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: "Farah" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Farah Aziz/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch), "the words unchanged are not sent").toEqual({ version: 1, attendees: [FARAH] });
  });

  it("keeps a call's \"Call on … by …\" line out of the form: it stays as logged", async () => {
    const call = noteOf({ kind: "screening", body: "Call on 8 Dec 2026 by Hafiz Rahman\n\nRFL: wants regional scope" });
    serve([call]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    expect(within(form).getByText("Call on 8 Dec 2026 by Hafiz Rahman (stays as logged)")).toBeTruthy();
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("wants regional scope");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("");
  });

  it("edits a screening note written as text with a tag as its text: taking the tag out untags them", async () => {
    const note = noteOf({ kind: "screening", body: "RFL: wants regional scope\n\n@Ben Lee please call her back", mentions: [{ id: BEN, name: "Ben Lee" }] });
    serve([note]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const box = await within(reader).findByRole("textbox", { name: "Note" });
    expect((box as HTMLTextAreaElement).value).toBe(note.body);
    fireEvent.change(box, { target: { value: "RFL: wants regional scope\n\nPlease call her back" } });
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, body: "RFL: wants regional scope\n\nPlease call her back", mentions: [] });
  });

  it("keeps the tag of a teammate renamed since they were tagged when the words are fixed", async () => {
    // Tagged as "@Farah binti Aziz"; her name is "Farah Aziz" now, so the text does not name her as she is.
    const note = noteOf({ body: "@Farah binti Aziz plese call her", mentions: [{ id: FARAH, name: "Farah Aziz" }, { id: BEN, name: "Ben Lee" }] });
    serve([note]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const box = await within(reader).findByRole("textbox", { name: "Note" });
    fireEvent.change(box, { target: { value: "@Farah binti Aziz please call her" } });
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch), "the words only: both stay tagged").toEqual({ version: 1, body: "@Farah binti Aziz please call her" });
  });

  it("edits a screening note typed from the questions as its text, not lost under empty sections", async () => {
    const body = "Current role and reason for leaving: Team lead, wants regional scope\nNotice period and availability: 1 month";
    serve([noteOf({ kind: "screening", body })]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    expect((await within(reader).findByRole<HTMLTextAreaElement>("textbox", { name: "Note" })).value).toBe(body);
    expect(within(reader).queryByLabelText("RFL")).toBeNull();
  });

  it("opens a screening call's notes to edit from the calls on top", async () => {
    const screening = noteOf({ id: "note_01scr", kind: "screening", body: "RFL: wants regional scope" });
    const other = noteOf({ body: "Prefers hybrid work", createdAt: "2026-12-03T09:00:00Z" });
    serve([other, screening], [{ id: "scl_1", calledOn: "2026-12-02", calledBy: ME, calledByName: "Aina Zulkifli", noteId: screening.id,
      salaryRecorded: false, createdAt: "2026-12-02T09:00:00Z" }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const calls = await screen.findByRole("region", { name: "Screening calls" });
    fireEvent.click(await within(calls).findByRole("button", { name: "Edit the call's notes" }));
    const reader = screen.getByRole("article", { name: "Note" });
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("wants regional scope");
  });
});

// The owner's recruiters (no "See the company's dropdown options" in their role): Edit on their own
// screening call said Loading… for ever, as the refused read of the call sections is never tried again.
describe("editing a call for a role that may not read the company's settings", () => {
  const RECRUITER: Permission[] = [...WRITE, "notes.sensitive:read", "candidates:read"]; // no settings:read
  const screening = noteOf({ id: "note_01scr", kind: "screening", body: "RFL: wants regional scope\nLF: payroll lead\n\nOpen to Penang" });
  const onTop = [{ id: "scl_1", calledOn: "2026-12-02", calledBy: ME, calledByName: "Aina Zulkifli", noteId: screening.id, salaryRecorded: false, createdAt: "2026-12-02T09:00:00Z" }];
  function serveWithout(notes: Note[], fields: never, calls: unknown[] = []) {
    return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/settings/fields" ? fields : ok(path === "/v1/notes" ? { items: [...notes], hiddenSensitive: 0 }
        : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: calls } : { items: [] }),
    )) as never);
  }
  const refused = () => failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403);

  it("opens their own screening call to edit in HyPlug's own sections, says why, and saves it", async () => {
    const get = serveWithout([screening], refused(), onTop);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...screening, version: 2 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const calls = await screen.findByRole("region", { name: "Screening calls" });
    fireEvent.click(await within(calls).findByRole("button", { name: "Edit the call's notes" }));
    const reader = screen.getByRole("article", { name: "Note" });
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    expect(within(reader).queryByText("Loading…"), "never loading for ever").toBeNull();
    expect(get).toHaveBeenCalledWith("/v1/settings/fields");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("wants regional scope");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("LF").value).toBe("payroll lead");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Open to Penang");
    expect(within(form).getByRole("status").textContent).toBe(
      "Your role can't see the company's call sections, so this call opens in HyPlug's own. Nothing in it is lost. An admin can allow it in Settings › Roles & access, under “Settings (dropdowns and fields)”.");
    fireEvent.change(within(form).getByLabelText("LF"), { target: { value: "payroll lead, wants a team" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ body: "RFL: wants regional scope\nLF: payroll lead, wants a team\n\nOpen to Penang", version: 1 });
  });

  it("opens an update call in HyPlug's own sections when the company's did not load", async () => {
    const call = noteOf({ kind: "update_call", body: "Next steps: Call back on Monday" });
    serveWithout([call], failure("INTERNAL", "Something went wrong.", undefined, 500));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the update call" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Next steps").value).toBe("Call back on Monday");
    expect(within(form).getByRole("status").textContent).toBe("The company's call sections did not load, so this call opens in HyPlug's own. Nothing in it is lost.");
  });

  it("says plainly which permission to ask for when the server refuses the edit for the role", async () => {
    serve([noteOf({ body: "Prefers hybrid work" })]);
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "notes:create" }, 403));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the note" });
    fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "Prefers hybrid work, 3 days in" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("Your role can't edit this note. An admin can allow it in Settings › Roles & access (Write notes).");
  });
});

describe("editing a note", () => {
  it("edits a general note inline; Cancel leaves it as it was", async () => {
    const note = noteOf({ body: "Prefers hybrid work" });
    serve([note]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    let reader = await openEditor();
    const box = within(reader).getByRole("textbox", { name: "Note" });
    expect((box as HTMLTextAreaElement).value).toBe("Prefers hybrid work");
    expect(document.activeElement, "the keyboard lands in the editor, not on the page").toBe(box);
    fireEvent.change(box, { target: { value: "Prefers hybrid work, 3 days in office" } });
    fireEvent.click(within(reader).getByRole("button", { name: "Cancel" }));
    expect(within(reader).getByText("Prefers hybrid work")).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
    expect(document.activeElement, "back on the Edit button").toBe(within(reader).getByRole("button", { name: "Edit" }));

    reader = await openEditor();
    fireEvent.change(within(reader).getByRole("textbox", { name: "Note" }), { target: { value: "Prefers hybrid work, 3 days in office" } });
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 1, body: "Prefers hybrid work, 3 days in office" }); });
    await waitFor(() => { expect(document.activeElement).toBe(within(reader).getByRole("button", { name: "Edit" })); });
  });

  it("says someone else changed it (409), and Reload brings their version", async () => {
    const note = noteOf({ body: "Prefers hybrid work" });
    const get = serve([note]);
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "This note was changed by someone else.", undefined, 409));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    fireEvent.change(within(reader).getByRole("textbox", { name: "Note" }), { target: { value: "Mine" } });
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    const alert = await within(reader).findByRole("alert");
    expect(alert.textContent).toContain(SOMEONE_ELSE_CHANGED);
    const reads = get.mock.calls.filter((c) => c[0] === "/v1/notes").length;
    fireEvent.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => { expect(get.mock.calls.filter((c) => c[0] === "/v1/notes").length).toBeGreaterThan(reads); });
    await waitFor(() => { expect(within(reader).queryByRole("form")).toBeNull(); });
  });

  it("saves from the version it was opened at, though the notes were read again meanwhile", async () => {
    const note = noteOf({ body: "Prefers hybrid work" });
    const notes = [note];
    serve(notes);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "This note was changed by someone else.", undefined, 409));
    const { client } = renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    fireEvent.change(within(reader).getByRole("textbox", { name: "Note" }), { target: { value: "Mine" } });
    // Someone else saves it meanwhile; back to the tab, the notes are read again.
    notes[0] = { ...note, body: "Theirs", version: 2, editedAt: `${String(new Date().getFullYear())}-12-09T03:00:00Z`, editedBy: { id: BEN, name: "Ben Lee" } };
    await client.invalidateQueries({ queryKey: notesKey("candidate", candidateId) });
    await within(reader).findByText("Edited 9 Dec by Ben");
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch), "not the version read later: theirs is not overwritten").toEqual({ version: 1, body: "Mine" });
    expect((await within(reader).findByRole("alert")).textContent).toContain(SOMEONE_ELSE_CHANGED);
  });

  it("shows who edited a note and when, on it and in the list", async () => {
    const year = new Date().getFullYear();
    serve([noteOf({ body: "Prefers hybrid work", version: 3, editedAt: `${String(year)}-12-09T03:00:00Z`, editedBy: { id: BEN, name: "Aisyah Rahman" } })]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={["notes:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(await within(reader).findByText("Edited 9 Dec by Aisyah")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Notes and changes" })).getByText(/edited/)).toBeTruthy();
    expect(within(reader).queryByRole("button", { name: "Edit" }), "only who may write notes edits").toBeNull();
  });

  it("offers Edit only to the writer, or a role that edits anyone's (Edit notes), and never on a kept call or WhatsApp messages", async () => {
    const theirs = noteOf({ authorId: BEN, authorName: "Ben Lee", body: "Ben's note" });
    serve([theirs]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    let reader = await screen.findByRole("article", { name: "Note" });
    await within(reader).findByText("Ben's note");
    expect(within(reader).queryByRole("button", { name: "Edit" }), "someone else's").toBeNull();
    cleanup();

    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={[...WRITE, "notes.any:update"]} />);
    reader = await screen.findByRole("article", { name: "Note" });
    expect(await within(reader).findByRole("button", { name: "Edit" }), "Edit notes: anyone's").toBeTruthy();
    cleanup();

    for (const kind of ["transcript", "whatsapp"] as const) {
      vi.restoreAllMocks();
      serve([noteOf({ kind, body: "Kept as it was", sensitive: kind === "transcript" })]);
      renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={[...WRITE, "notes.any:update", "notes.sensitive:read"]} />);
      reader = await screen.findByRole("article", { name: "Note" });
      await within(reader).findByText("Kept as it was");
      expect(within(reader).queryByRole("button", { name: "Edit" }), kind).toBeNull();
      cleanup();
    }
  });
});
