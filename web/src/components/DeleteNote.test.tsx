import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { setToken } from "../auth";
import { failure, ok, renderWithClient } from "../test-utils";
import { notificationsKey } from "./Notifications";
import { Timeline } from "./Timeline";

const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
beforeEach(() => { setToken(tokenOf("usr_01dana")); }); // Dana Lim, a recruiter: Aina's notes are not theirs
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const subjectId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const call: Note = {
  id: "note_01upd", subjectType: "candidate", subjectId, kind: "update_call", body: "Next steps: Call back on Monday",
  sensitive: false, authorId: "usr_01aina", authorName: "Aina Rahman", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 1,
};

function serve(notes: Note[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes" ? ok({ items: notes, hiddenSensitive: 0 }) : ok({ items: [] }))) as never);
}

it("lets a role that deletes anyone's notes delete a call note from the reader, asking first (1.127.0)", async () => {
  let notes = [call];
  serve(notes);
  const del = vi.spyOn(api, "DELETE").mockImplementation((() => { notes = []; serve(notes); return Promise.resolve({ data: undefined, response: new Response(null, { status: 204 }) }); }) as never);
  const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:delete", "notes.any:delete"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  const button = await within(reader).findByRole("button", { name: "Delete note" });

  fireEvent.click(button);
  expect(ask).toHaveBeenLastCalledWith("Delete this update call note by Aina Rahman? It cannot be undone.");
  expect(del, "not without a yes").not.toHaveBeenCalled();

  fireEvent.click(button);
  await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/notes/{noteId}", { params: { path: { noteId: "note_01upd" } } }); });
  await waitFor(() => { expect(screen.queryByText(/Call back on Monday/)).toBeNull(); });
});

it("takes the note's /date reminders out of the tasks and the bell at once: they go with it (review of 1.136.0)", async () => {
  serve([call]);
  vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const { client } = renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:delete", "notes.any:delete"]} />);
  const refreshed = vi.spyOn(client, "invalidateQueries");
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  await waitFor(() => {
    const keys = refreshed.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["tasks"]);
    expect(keys).toContainEqual(notificationsKey);
    expect(keys, "and one Bola put on the calendar (1.253.13)").toContainEqual(["calendar"]);
    expect(keys, "and it may have been the last contact a list shows").toContainEqual(["last-contacts"]);
  });
});

it("offers no Delete to those who may not delete others' notes", async () => {
  serve([call]);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  await within(reader).findByText(/Call back on Monday/);
  expect(within(reader).queryByRole("button", { name: "Delete note" })).toBeNull();
});

it("says a reference check from a file takes its file off CV and files (1.158.0)", async () => {
  serve([{ ...call, kind: "reference", sensitive: true, file: { documentId: "doc_1", fileName: "Reference.pdf", available: true } }]);
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:delete", "notes.any:delete", "notes.sensitive:read"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  expect(within(reader).getByText("Reference.pdf")).toBeTruthy(); // the file shows with its note
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  expect(ask).toHaveBeenLastCalledWith("Delete this reference check note by Aina Rahman? Its file, Reference.pdf, is deleted from CV and files too. It cannot be undone.");
});

it("says a reference check whose file is in the Bin takes it out of the Bin too", async () => {
  serve([{ ...call, kind: "reference", sensitive: true, file: { documentId: "doc_1", fileName: "Reference.pdf", available: false } }]);
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:delete", "notes.any:delete", "notes.sensitive:read"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  expect(ask).toHaveBeenLastCalledWith("Delete this reference check note by Aina Rahman? Its file, Reference.pdf, is deleted from the Bin too if it is there. It cannot be undone.");
});

it("lets a role edit anyone's notes without deleting them: Edit anyone's notes and Delete anyone's notes are apart", async () => {
  serve([call]); // Aina's, not theirs
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:update", "notes:delete", "notes.any:update"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  expect(await within(reader).findByRole("button", { name: "Edit" }), "Edit anyone's notes").toBeTruthy();
  expect(within(reader).queryByRole("button", { name: "Delete note" }), "no Delete anyone's notes").toBeNull();
});

it("lets a recruiter delete their own note (Delete notes), as the server always let them", async () => {
  serve([{ ...call, authorId: "usr_01dana", authorName: "Dana Lim" }]);
  const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:update", "notes:delete"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/notes/{noteId}", { params: { path: { noteId: call.id } } }); });
});

it("greys out Delete on their own note for a role that may edit notes but not delete them, saying which permission", async () => {
  serve([{ ...call, authorId: "usr_01dana", authorName: "Dana Lim" }]);
  const del = vi.spyOn(api, "DELETE");
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:update"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  expect(await within(reader).findByRole("button", { name: "Edit" })).toBeTruthy();
  const button = within(reader).getByRole<HTMLButtonElement>("button", { name: "Delete note" });
  expect(button.disabled).toBe(true);
  expect(button.title).toBe("Your role can't delete notes. An admin can allow it in Settings › Roles & access (Delete notes).");
  fireEvent.click(button);
  expect(del).not.toHaveBeenCalled();
});

it("says plainly which permission to ask for when the server refuses the delete for the role", async () => {
  serve([call]);
  vi.spyOn(api, "DELETE").mockResolvedValue(failure("FORBIDDEN", "Your role can't delete someone else's note.", { permission: "notes.any:delete" }, 403));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:delete", "notes.any:delete"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  expect((await within(reader).findByRole("alert")).textContent).toBe(
    "Your role can't delete someone else's note. An admin can allow it in Settings › Roles & access (Delete anyone's notes).");
});
