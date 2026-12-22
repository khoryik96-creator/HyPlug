// A call's outcome saved before 1.200.2 stays when its note is edited; it is no longer changed there.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { setToken } from "../auth";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { Timeline } from "./Timeline";

const ME = "usr_01aina0000000000000000000a";
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const candidateId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const WRITE: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete"]; // a recruiter by default

function noteOf(over: Partial<Note>): Note {
  return { id: "note_01upd", subjectType: "candidate", subjectId: candidateId, kind: "call", body: "Driving, ring after lunch", sensitive: false,
    authorId: ME, authorName: "Aina Zulkifli", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 3, ...over };
}

function serve(notes: Note[]) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [...notes], hiddenSensitive: 0 } : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] },
  ))) as never);
}

async function editor(name: string) {
  const reader = await screen.findByRole("article", { name: "Note" });
  fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
  return within(reader).findByRole("form", { name });
}

beforeEach(() => { setToken(tokenOf(ME)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("editing a call saved with an outcome", () => {
  it("offers no outcome and keeps the one it has: only the words are sent", async () => {
    const call = noteOf({ outcome: "call_back" });
    serve([call]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...call, body: "Ring after lunch", version: 4 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const form = await editor("Edit the note");
    expect(within(form).queryByRole("group", { name: "How did it end? (optional)" })).toBeNull();
    expect(within(form).queryByRole("button", { name: "Interested" })).toBeNull();
    fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "Ring after lunch" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ body: "Ring after lunch", version: 3 });
  });
});
