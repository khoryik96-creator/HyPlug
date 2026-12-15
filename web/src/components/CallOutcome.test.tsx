// How a call ended: no longer asked on the call forms (1.200.2); a note saved
// with an outcome before keeps it, as a small tag on the timeline (1.195.0).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { NoteForm } from "./NoteForm";
import { NoteReader, NoteRow } from "./TimelineParts";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a call's note, without asking how it ended (1.200.2)", () => {
  it("offers no outcome on a call and saves the note without one", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(["automations.tasks:read"])) : ok({ items: [], hiddenSensitive: 0 }))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "call" } });
    await waitFor(() => { expect(api.GET).toHaveBeenCalledWith("/v1/me"); });
    expect(screen.queryByRole("group", { name: "How did it end? (optional)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Call back" })).toBeNull();
    expect(screen.queryByText(/Suggested:/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Driving, ring after lunch" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/notes", expect.anything()); });
    const body = sentBody(post) as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "call", body: "Driving, ring after lunch" });
    expect(body.outcome).toBeUndefined();
    expect(post.mock.calls.map((c) => c[0]), "no outcome suggested").toEqual(["/v1/notes"]);
  });
});

describe("a call's outcome on the timeline (1.195.0)", () => {
  const note: Schemas["Note"] = {
    id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "call", body: "Driving, ring after lunch", sensitive: false,
    authorId: "usr_1", authorName: "Aina Musa", createdAt: "2026-12-11T02:00:00Z", mentions: [], attendees: [], version: 1, outcome: "call_back",
  };

  it("is a small tag on the note in the list and when read in full", () => {
    renderWithClient(<ul><NoteRow note={note} chosen={false} linked={false} onChoose={() => undefined} /></ul>);
    expect(screen.getByText("Call back").className).toBe("outcome-tag o-call_back");
    cleanup();
    renderWithClient(<NoteReader note={note} />);
    expect(screen.getByText("Call back").className).toBe("outcome-tag o-call_back");
    cleanup();
    renderWithClient(<NoteReader note={{ ...note, outcome: undefined }} />);
    expect(screen.queryByText("Call back")).toBeNull();
  });
});
