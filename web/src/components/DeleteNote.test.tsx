import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Note } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { notificationsKey } from "./Notifications";
import { Timeline } from "./Timeline";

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

it("lets an owner or admin delete a call note from the reader, asking first (1.127.0)", async () => {
  let notes = [call];
  serve(notes);
  const del = vi.spyOn(api, "DELETE").mockImplementation((() => { notes = []; serve(notes); return Promise.resolve({ data: undefined, response: new Response(null, { status: 204 }) }); }) as never);
  const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:manage"]} />);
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
  const { client } = renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:manage"]} />);
  const refreshed = vi.spyOn(client, "invalidateQueries");
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  await waitFor(() => {
    const keys = refreshed.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["tasks"]);
    expect(keys).toContainEqual(notificationsKey);
    expect(keys, "and one Bola put on the calendar (1.253.11)").toContainEqual(["calendar"]);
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
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:manage", "notes.sensitive:read"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  expect(within(reader).getByText("Reference.pdf")).toBeTruthy(); // the file shows with its note
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  expect(ask).toHaveBeenLastCalledWith("Delete this reference check note by Aina Rahman? Its file, Reference.pdf, is deleted from CV and files too. It cannot be undone.");
});

it("says a reference check whose file is in the Bin takes it out of the Bin too", async () => {
  serve([{ ...call, kind: "reference", sensitive: true, file: { documentId: "doc_1", fileName: "Reference.pdf", available: false } }]);
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  renderWithClient(<Timeline subjectType="candidate" subjectId={subjectId} permissions={["notes:read", "notes:create", "notes:manage", "notes.sensitive:read"]} />);
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Delete note" }));
  expect(ask).toHaveBeenLastCalledWith("Delete this reference check note by Aina Rahman? Its file, Reference.pdf, is deleted from the Bin too if it is there. It cannot be undone.");
});
