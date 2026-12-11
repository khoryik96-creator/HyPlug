import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { renderWithClient } from "../test-utils";
import { callLines, callRuns, FOLD_AT } from "./callLines";
import { NoteReader } from "./TimelineParts";

afterEach(() => { cleanup(); });

const spoken = "Okay so the candidate is currently at Maju Foods and handles the regional payroll for four countries. "
  + "She is open to moving if the role is regional and the package is better than what she has now, and she can start in a month. "
  + "Her manager is leaving soon so she is looking actively and has two other interviews this week as well.";
const note = (kind: Schemas["NoteKind"], body: string): Schemas["Note"] => ({
  id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina",
  createdAt: "2026-12-11T02:00:00Z", mentions: [], attendees: [], version: 1,
});

describe("audio notes not sorted by AI are folded (1.175.0)", () => {
  it("folds a screening note's long unsorted words under one line, its answers shown", () => {
    renderWithClient(<NoteReader note={note("screening", `RFL: wants a regional role\nNotice: 1 month\n\n${spoken}`)} />);
    expect(screen.getByText("RFL")).toBeTruthy();
    expect(screen.getByText("wants a regional role")).toBeTruthy();
    const fold = screen.getByText("Call words, not sorted").closest("details") as HTMLDetailsElement;
    expect(fold.open, "folded").toBe(false);
    expect(fold.querySelector("summary")?.textContent).toMatch(/· \d+ words$/);
    fireEvent.click(screen.getByText("Call words, not sorted"));
    expect(fold.open, "opened on a click").toBe(true);
  });

  it("leaves a short line as it is", () => {
    renderWithClient(<NoteReader note={note("update_call", "RFL: wants a regional role\nCall back on Friday.")} />);
    expect(screen.getByText("Call back on Friday.")).toBeTruthy();
    expect(screen.queryByText("Call words, not sorted")).toBeNull();
  });

  it("folds a whole call as recorded", () => {
    renderWithClient(<NoteReader note={note("transcript", `${spoken}\n${spoken}`)} />);
    const fold = screen.getByText("The whole call, as recorded").closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
  });

  it("runs unlabelled lines together, folding only a long run", () => {
    const runs = callRuns(callLines(`RFL: regional\nfirst words\nmore words\nNotice: 1 month\n${"x ".repeat(FOLD_AT)}`));
    expect(runs.map((r) => [r.label, r.lines.length, r.long])).toEqual([["RFL", 1, false], [null, 2, false], ["Notice", 1, false], [null, 1, true]]);
  });
});
