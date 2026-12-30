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
const WRITE: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete"]; // a recruiter by default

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
    await waitFor(() => { expect(within(reader).queryByRole("form", { name: /^Edit/ })).toBeNull(); });
    expect(readCallDraft("candidate.update_call", candidateId), "the new call's draft is as it was").toMatchObject(draft);
  });

  it("opens an update call written with Availability and notice with its words in a box of their own, where they stood (1.257.0)", async () => {
    const body = "Interest and motivation: Still keen\nAvailability and notice: Can start in March\nNext steps: Call back on Monday";
    serve([noteOf({ kind: "update_call", body })]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(noteOf({ kind: "update_call", body, version: 2 })));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const form = await within(await openEditor()).findByRole("form", { name: "Edit the update call" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Availability and notice").value).toBe("Can start in March");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Interest and motivation").value, "not under the section before it").toBe("Still keen");
    fireEvent.change(within(form).getByLabelText("Next steps"), { target: { value: "Call back on Tuesday" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, body: "Interest and motivation: Still keen\nAvailability and notice: Can start in March\nNext steps: Call back on Tuesday" });
  });

  it("asks for no Availability and notice on an update call written without it", async () => {
    serve([noteOf({ kind: "update_call", body: "Next steps: Call back on Monday" })]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const form = await within(await openEditor()).findByRole("form", { name: "Edit the update call" });
    expect(within(form).queryByLabelText("Availability and notice")).toBeNull();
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

  it("opens a screening call's notes to edit from the reader, which opens on the call (no box of calls on top)", async () => {
    const screening = noteOf({ id: "note_01scr", kind: "screening", body: "RFL: wants regional scope" });
    const other = noteOf({ body: "Prefers hybrid work", createdAt: "2026-12-03T09:00:00Z" });
    serve([other, screening], [{ id: "scl_1", calledOn: "2026-12-02", calledBy: ME, calledByName: "Aina Zulkifli", noteId: screening.id,
      salaryRecorded: false, createdAt: "2026-12-02T09:00:00Z" }]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    expect(screen.queryByRole("region", { name: "Screening calls" })).toBeNull();
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("wants regional scope");
    fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("wants regional scope");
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
    await waitFor(() => { expect(within(reader).queryByRole("form", { name: /^Edit/ })).toBeNull(); });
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

  it("offers Edit only to the writer, or a role that edits anyone's (Edit anyone's notes), and never on a kept call or WhatsApp messages", async () => {
    const theirs = noteOf({ authorId: BEN, authorName: "Ben Lee", body: "Ben's note" });
    serve([theirs]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    let reader = await screen.findByRole("article", { name: "Note" });
    await within(reader).findByText("Ben's note");
    expect(within(reader).queryByRole("button", { name: "Edit" }), "someone else's").toBeNull();
    cleanup();

    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={[...WRITE, "notes.any:update"]} />);
    reader = await screen.findByRole("article", { name: "Note" });
    expect(await within(reader).findByRole("button", { name: "Edit" }), "Edit anyone's notes").toBeTruthy();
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
