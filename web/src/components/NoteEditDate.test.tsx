// /date when editing a saved note (1.184.1): typing /date in the editor
// opens the "Remind me on" calendar as when writing a note, the day chosen
// is written in, and Save sends the days in it from today on (the server
// adds only those it does not remind of yet). The same in a call's "Other
// notes" box.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { setToken } from "../auth";
import { ok, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { dateMark, localDay as anyDay } from "./noteDates";
import { Timeline } from "./Timeline";

const ME = "usr_01aina0000000000000000000a";
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const candidateId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const WRITE: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete"]; // a recruiter by default

/** A day from today where the agency is (testMe's Kuala Lumpur), as the calendar counts. */
const localDay = (days: number) => anyDay(days, new Date(), "Asia/Kuala_Lumpur");

function noteOf(over: Partial<Note>): Note {
  return { id: "note_01upd", subjectType: "candidate", subjectId: candidateId, kind: "general", body: "x", sensitive: false,
    authorId: ME, authorName: "Aina Zulkifli", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 1, ...over };
}

function serve(notes: Note[], permissions: Permission[] = [...WRITE, "automations.tasks:read"]) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [...notes], hiddenSensitive: 0 } : path === "/v1/me" ? testMe(permissions)
      : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] },
  ))) as never);
}

async function openEditor() {
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
  return reader;
}

/** Types into the box as a person would (an input event), the caret at its end. */
function type(box: HTMLTextAreaElement, text: string) {
  fireEvent.input(box, { target: { value: text } });
}

beforeEach(() => { setToken(tokenOf(ME)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe("/date when editing a note", () => {
  it("opens the calendar under the note; the day goes in its place and Save sends the reminder", async () => {
    const note = noteOf({ body: "Ask about her notice period" });
    serve([note]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...note, version: 2 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const box = within(reader).getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
    await waitFor(() => { expect(box.placeholder).toBe("Type @ to tag a teammate, /date for a reminder"); });
    type(box, "Ask about her notice period /date");
    const panel = await within(reader).findByRole("group", { name: "Remind me on" });
    fireEvent.click(within(panel).getByRole("button", { name: "Tomorrow" }));
    const tomorrow = localDay(1);
    expect(box.value).toBe(`Ask about her notice period ${dateMark(tomorrow)} `);
    expect(within(reader).queryByRole("group", { name: "Remind me on" })).toBeNull();
    expect(within(reader).getByText(/^🔔 Reminds you on/).textContent).toContain(dateMark(tomorrow).slice(3));

    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, body: `Ask about her notice period ${dateMark(tomorrow)} `, reminders: [tomorrow] });
  });

  it("sends the days in it from today on (a past one is only words), and blocks more than 5", async () => {
    const soon = localDay(2);
    const note = noteOf({ body: `Call back ${dateMark(soon)}` });
    serve([note]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const box = within(reader).getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
    await waitFor(() => { expect(box.placeholder).toContain("/date"); });
    const six = [1, 2, 3, 4, 5, 6].map((d) => dateMark(localDay(d))).join(" ");
    type(box, `Call back ${six}`);
    expect((await within(reader).findByRole("alert")).textContent).toContain("(at most 5: take some out)");
    expect(within(reader).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);

    type(box, `Call back soon ${dateMark(soon)} (met on 📅 1 Jan 2020)`);
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch), "the server adds only a day it does not remind of yet")
      .toEqual({ version: 1, body: `Call back soon ${dateMark(soon)} (met on 📅 1 Jan 2020)`, reminders: [soon] });
  });

  it("leaves with Cancel while too many days block Save (in a note and a call's Other notes)", async () => {
    const six = [1, 2, 3, 4, 5, 6].map((d) => dateMark(localDay(d))).join(" ");
    const note = noteOf({ body: "Call back" });
    const call = noteOf({ id: "note_01call", kind: "update_call", body: "Next steps: Call back on Monday\n\nAsked about Penang", createdAt: "2026-12-01T09:00:00Z" });
    for (const [n, open] of [[note, "Edit the note"], [call, "Edit the update call"]] as const) {
      serve([n]);
      const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(n));
      renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
      const reader = await openEditor();
      const form = await within(reader).findByRole("form", { name: open });
      const box = within(form).getAllByRole<HTMLTextAreaElement>("textbox").at(-1);
      if (!box) throw new Error("no box");
      await waitFor(() => { expect(box.placeholder).toContain("/date"); });
      type(box, `Call back ${six}`);
      expect((await within(form).findByRole("alert")).textContent).toContain("(at most 5: take some out)");
      expect(within(form).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
      const cancel = within(form).getByRole<HTMLButtonElement>("button", { name: "Cancel" });
      expect(cancel.disabled, "Cancel always leaves").toBe(false);
      fireEvent.click(cancel);
      await waitFor(() => { expect(within(reader).queryByRole("form", { name: open })).toBeNull(); });
      expect(patch).not.toHaveBeenCalled();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("works in a call's Other notes box", async () => {
    const call = noteOf({ kind: "update_call", body: "Next steps: Call back on Monday\n\nAsked about Penang" });
    serve([call]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(call));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const form = await within(reader).findByRole("form", { name: "Edit the update call" });
    const box = within(form).getByLabelText<HTMLTextAreaElement>("Other notes");
    await waitFor(() => { expect(box.placeholder).toBe("Type /date for a reminder"); });
    type(box, "Asked about Penang /date");
    const day = localDay(10);
    fireEvent.change(await within(form).findByLabelText("Day to be reminded"), { target: { value: day } });
    fireEvent.click(within(form).getByRole("button", { name: "Set reminder" }));
    expect(box.value).toBe(`Asked about Penang ${dateMark(day)} `);
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 1, reminders: [day] });
    expect((sentBody(patch) as { body: string }).body).toContain(`Asked about Penang ${dateMark(day)}`);
  });

  it("is not offered to a role that does not see tasks", async () => {
    const note = noteOf({ body: "Ping" });
    const get = serve([note], WRITE);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(note));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await openEditor();
    const box = within(reader).getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/me"); });
    type(box, "Ping /date");
    expect(within(reader).queryByRole("group", { name: "Remind me on" })).toBeNull();
    expect(box.placeholder).toBe("Type @ to tag a teammate");
    type(box, `Ping ${dateMark(localDay(2))}`);
    fireEvent.click(within(reader).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).not.toHaveProperty("reminders");
  });
});
