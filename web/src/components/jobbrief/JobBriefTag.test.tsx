// The tag Job brief on a kept call with a client's contact, in the contact's Activity.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../../api/client";
import { setToken } from "../../auth";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../../test-utils";
import { tokenOf } from "../repliesTestApi";
import { Timeline } from "../Timeline";

const contactId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7";
const WRITE: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete"]; // a recruiter by default
const BRIEFS = [["job-briefs"], ["suggestions"], ["matches"]];
const noteOf = (over: Partial<Note>): Note => ({ id: "note_1", subjectType: "contact", subjectId: contactId, kind: "client_meeting", body: "Roles discussed: Finance Manager",
  sensitive: false, authorId: "usr_1", authorName: "Aina Yusof", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 3, ...over });

/** The server: the contact's notes as they are now; a change of the tag is kept, or answered as the test says. */
function serve(...notes: Note[]) {
  const at = { notes, answer: null as object | null };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: at.notes, hiddenSensitive: 0 } : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation(((_path: string, { body }: { body: { jobBrief?: boolean } }) => {
    if (at.answer) return Promise.resolve(at.answer);
    at.notes = at.notes.map(({ jobBrief, ...n }) => ({ ...n, version: n.version + 1, ...(body.jobBrief ?? jobBrief ? { jobBrief: true } : {}) }));
    return Promise.resolve(ok(at.notes[0]));
  }) as never);
  return { at, patch };
}
const show = (permissions = WRITE, subjectType: "contact" | "candidate" = "contact") => renderWithClient(<Timeline subjectType={subjectType} subjectId={contactId} permissions={permissions} />);
const reader = () => screen.findByRole("article", { name: "Note" });
const toggle = async () => within(await reader()).findByRole("button", { name: "Job brief" });

beforeEach(() => { setToken(tokenOf("usr_1")); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a kept call with a client's contact", () => {
  it("is tagged Job brief by a press, and says so in the list; the client's jobs read it from then on", async () => {
    const { patch } = serve(noteOf({}));
    const { client } = show();
    const pill = await toggle();
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    const row = screen.getByRole("button", { name: /^Client meeting/ });
    expect(row.querySelector(".brief-tag")).toBeNull();
    const again = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(pill);
    await waitFor(() => { expect(patch).toHaveBeenCalledWith("/v1/notes/{noteId}", { params: { path: { noteId: "note_1" } }, body: { version: 3, jobBrief: true } }); });
    expect((await toggle()).getAttribute("aria-pressed"), "at once").toBe("true");
    await waitFor(() => { expect(row.querySelector(".brief-tag")?.textContent).toBe("Job brief"); });
    expect(row.getAttribute("aria-label") ?? row.textContent).toContain("Client meeting Job brief · Aina");
    expect(again.mock.calls.map((c) => c[0]?.queryKey)).toEqual([["notes", "contact", contactId], ["activity", "contact", contactId], ...BRIEFS]);
  });

  it("asks before the tag is taken off: jobs may use it", async () => {
    const { patch } = serve(noteOf({ jobBrief: true }));
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    show();
    fireEvent.click(await toggle());
    expect(ask).toHaveBeenLastCalledWith("Take the tag Job brief off this call? The jobs that use it as their brief stop using it.");
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(await toggle());
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 3, jobBrief: false }); });
    await waitFor(() => { expect(screen.queryAllByText("Job brief", { selector: ".brief-tag" })).toEqual([]); });
    expect((await toggle()).getAttribute("aria-pressed")).toBe("false");
  });

  it("says why the tag was refused, and reads the call again: a change made meanwhile is not written over", async () => {
    const { at, patch } = serve(noteOf({}));
    at.answer = failure("CONFLICT_STALE_VERSION", "Someone changed this note since you opened it.", undefined, 409);
    show();
    const pill = await toggle();
    at.notes = [noteOf({ version: 4, body: "Roles discussed: two finance managers" })];
    fireEvent.click(pill);
    expect((await screen.findByRole("alert")).textContent).toContain("Someone changed this note since you opened it.");
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => { expect(screen.getAllByText(/two finance managers/).length).toBeGreaterThan(0); });
    at.answer = null;
    fireEvent.click(pill);
    await waitFor(() => { expect(sentBody(patch, 1)).toEqual({ version: 4, jobBrief: true }); });
    await waitFor(() => { expect(screen.queryByRole("alert")).toBeNull(); });
  });

  it("only says the tag to those who may not edit the call, and to everyone while its words are being changed", async () => {
    serve(noteOf({ jobBrief: true, authorId: "usr_2", authorName: "Ben Tan" }));
    show(); // a colleague's call
    expect((await reader()).querySelector(".brief-tag")?.textContent).toBe("Job brief");
    expect(within(await reader()).queryByRole("button", { name: "Job brief" })).toBeNull();
    cleanup();
    serve(noteOf({ jobBrief: true }));
    show();
    await toggle();
    fireEvent.click(within(await reader()).getByRole("button", { name: "Edit" }));
    await waitFor(async () => { expect(within(await reader()).queryByRole("button", { name: "Job brief" })).toBeNull(); });
    expect((await reader()).querySelector(".brief-tag")).toBeTruthy();
    cleanup();
    serve(noteOf({ authorId: "usr_2" }));
    show();
    await reader();
    expect(screen.queryByText("Job brief")).toBeNull();
  });

  it("has no tag on anything else: a note on the contact, a candidate's update call", async () => {
    serve(noteOf({ kind: "general" }));
    show();
    expect(await within(await reader()).findByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Job brief" })).toBeNull();
    cleanup();
    serve(noteOf({ kind: "update_call", subjectType: "candidate" }));
    show(WRITE, "candidate");
    expect(await within(await reader()).findByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Job brief" })).toBeNull();
  });

  it("tagged, is read again on the client's jobs when its words change or it is deleted", async () => {
    for (const [tagged, asked] of [[true, " It is tagged Job brief: the jobs that use it as their brief stop using it."], [false, ""]] as const) {
      const { patch } = serve(noteOf(tagged ? { jobBrief: true } : {}));
      const { client } = show();
      const again = vi.spyOn(client, "invalidateQueries");
      const briefsRead = () => again.mock.calls.some((c) => c[0]?.queryKey?.[0] === "job-briefs");
      fireEvent.click(await within(await reader()).findByRole("button", { name: "Edit" }));
      const words = await within(await reader()).findByRole("form", { name: /^Edit/ });
      fireEvent.change(within(words).getByLabelText("Roles discussed"), { target: { value: "Payroll clerk" } });
      fireEvent.click(within(words).getByRole("button", { name: "Save" }));
      await waitFor(() => { expect(patch).toHaveBeenCalled(); });
      await waitFor(() => { expect(again).toHaveBeenCalled(); });
      expect(briefsRead(), `reworded, tagged ${String(tagged)}`).toBe(tagged);
      await waitFor(() => { expect(screen.queryByRole("form", { name: /^Edit/ })).toBeNull(); });

      again.mockClear();
      const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
      const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
      fireEvent.click(within(await reader()).getByRole("button", { name: "Delete note" }));
      expect(ask).toHaveBeenLastCalledWith(`Delete this client meeting note by Aina Yusof?${asked} It cannot be undone.`);
      await waitFor(() => { expect(del).toHaveBeenCalled(); });
      await waitFor(() => { expect(again).toHaveBeenCalled(); });
      expect(briefsRead(), `deleted, tagged ${String(tagged)}`).toBe(tagged);
      cleanup();
      vi.restoreAllMocks();
    }
  });
});
