import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { NoteReader } from "./TimelineParts";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const RECRUITER: Permission[] = ["notes:read", "notes:create", "notes.sensitive:read", "candidates.compensation:read"];
// An invented call: no real person's words.
const WORDS = "So what made you look? No growth since the merger at Kopi Jaya. My notice is one month. ".repeat(20);

const fullCall = (summary?: Schemas["CallSummary"]): Schemas["Note"] => ({
  id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "transcript", body: WORDS, sensitive: true, authorId: "usr_1",
  authorName: "Aina Test", createdAt: "2026-12-15T07:50:00Z", mentions: [], attendees: [], version: 1, ...(summary ? { summary } : {}),
});

const done: Schemas["CallSummary"] = {
  status: "done",
  sections: [
    { heading: "situation", points: ["Payroll lead at Kopi Jaya for four years", "No growth since the merger"] },
    { heading: "availability", points: ["One month notice"] },
    { heading: "next_steps", points: ["<b>Send the CV</b> to the client on Friday"] },
  ],
};

const summary = () => screen.getByRole("region", { name: "Summary" });

describe("a full call's summary (1.202.0)", () => {
  it("shows its headings and short points below the call, without opening the call", () => {
    renderWithClient(<NoteReader note={fullCall(done)} permissions={RECRUITER} />);
    const fold = screen.getByText("The whole call, as recorded").closest("details") as HTMLDetailsElement;
    expect(fold.open, "the call stays folded").toBe(false);
    expect(fold.compareDocumentPosition(summary()) & Node.DOCUMENT_POSITION_FOLLOWING, "below the call").toBeTruthy();
    const part = within(summary());
    expect(part.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Situation", "Notice / availability", "Next steps"]);
    expect(part.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Payroll lead at Kopi Jaya for four years", "No growth since the merger", "One month notice", "<b>Send the CV</b> to the client on Friday",
    ]);
    expect(summary().querySelector("b"), "plain text, never markup").toBeNull();
    expect(part.queryByText("What they want"), "a heading with nothing is left out").toBeNull();
  });

  it("says it is being written, and shows it once written", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(done));
    renderWithClient(<NoteReader note={fullCall({ status: "writing", sections: [] })} permissions={RECRUITER} />);
    expect(within(summary()).getByText("The AI is writing the summary…")).toBeTruthy();
    await waitFor(() => { expect(within(summary()).getByText("One month notice")).toBeTruthy(); });
    expect(get).toHaveBeenCalledWith("/v1/call-summaries/{noteId}", expect.objectContaining({ params: { path: { noteId: "note_1" } } }));
  });

  it("says why one failed, and tries again", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ status: "writing", sections: [] }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ status: "writing", sections: [] }));
    renderWithClient(<NoteReader note={fullCall({ status: "failed", sections: [], error: "the AI provider is not answering" })} permissions={RECRUITER} />);
    expect(within(summary()).getByText("The summary could not be written: the AI provider is not answering")).toBeTruthy();
    fireEvent.click(within(summary()).getByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(within(summary()).getByText("The AI is writing the summary…")).toBeTruthy(); });
    expect(post).toHaveBeenCalledWith("/v1/call-summaries/{noteId}", { params: { path: { noteId: "note_1" } } });
  });

  it("offers Summarize on a call saved before summaries", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(done));
    renderWithClient(<NoteReader note={fullCall({ status: "none", sections: [] })} permissions={RECRUITER} />);
    fireEvent.click(within(summary()).getByRole("button", { name: "Summarize" }));
    await waitFor(() => { expect(within(summary()).getByText("Payroll lead at Kopi Jaya for four years")).toBeTruthy(); });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("says no AI provider is set up, and where to set one up for those who may", () => {
    renderWithClient(<NoteReader note={fullCall({ status: "ai_off", sections: [] })} permissions={[...RECRUITER, "aiproviders:manage"]} />);
    expect(summary().textContent).toBe("SummaryOff: no AI provider is set up. Set one up");
    expect(within(summary()).getByRole("link", { name: "Set one up" }).getAttribute("href")).toBe("#/ai-provider");
    expect(within(summary()).queryByRole("button")).toBeNull();
    cleanup();
    renderWithClient(<NoteReader note={fullCall({ status: "ai_off", sections: [] })} permissions={RECRUITER} />);
    expect(within(summary()).queryByRole("link")).toBeNull();
  });

  it("offers no button to a role that may not write notes", () => {
    renderWithClient(<NoteReader note={fullCall({ status: "none", sections: [] })} permissions={["notes:read", "notes.sensitive:read"]} />);
    expect(within(summary()).queryByRole("button")).toBeNull();
  });

  it("shows nothing where the server sent no summary: another kind of note, or none for this reader", () => {
    renderWithClient(<NoteReader note={fullCall()} permissions={RECRUITER} />);
    expect(screen.queryByRole("region", { name: "Summary" })).toBeNull();
    cleanup();
    renderWithClient(<NoteReader note={{ ...fullCall(done), kind: "screening", sensitive: false }} permissions={RECRUITER} />);
    expect(screen.queryByRole("region", { name: "Summary" })).toBeNull();
  });
});
