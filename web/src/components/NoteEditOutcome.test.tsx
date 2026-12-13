// A call's outcome changed or taken off when its note is edited (1.195.0).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { setToken } from "../auth";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { Timeline } from "./Timeline";

const ME = "usr_01aina0000000000000000000a";
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const candidateId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const WRITE: Permission[] = ["notes:read", "notes:create"];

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

describe("editing a call's outcome", () => {
  it("changes it with a tap, the words left as they are", async () => {
    const call = noteOf({ outcome: "call_back" });
    serve([call]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...call, outcome: "interested", version: 4 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const form = await editor("Edit the note");
    expect(within(form).getByRole("button", { name: "Call back" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(form).getByRole("button", { name: "Interested" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ outcome: "interested", version: 3 });
  });

  it("takes it off, and leaves without saving when nothing changed", async () => {
    const call = noteOf({ outcome: "no_answer" });
    serve([call]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...call, outcome: undefined, version: 4 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    let form = await editor("Edit the note");
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Edit the note" })).toBeNull(); });
    expect(patch, "nothing changed").not.toHaveBeenCalled();
    form = await editor("Edit the note");
    fireEvent.click(within(form).getByRole("button", { name: "No answer" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ outcome: null, version: 3 });
  });

  it("offers none on a reference check", async () => {
    serve([noteOf({ kind: "reference", body: "Strengths: reliable" })]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={WRITE} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
    await within(reader).findByRole("button", { name: "Save" });
    expect(within(reader).queryByRole("group", { name: "How did it end? (optional)" })).toBeNull();
  });
});
