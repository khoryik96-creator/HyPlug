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

describe("long other notes, where call words not sorted by the AI are kept, are folded (1.175.0)", () => {
  it("folds a screening note's long other notes under one line, its answers shown", () => {
    renderWithClient(<NoteReader note={note("screening", `RFL: wants a regional role\nNotice: 1 month\n\n${spoken}`)} />);
    expect(screen.getByText("RFL")).toBeTruthy();
    expect(screen.getByText("wants a regional role")).toBeTruthy();
    const fold = screen.getByText("Other notes").closest("details") as HTMLDetailsElement;
    expect(fold.open, "folded").toBe(false);
    expect(fold.querySelector("summary")?.textContent).toMatch(/· \d+ words$/);
    fireEvent.click(screen.getByText("Other notes"));
    expect(fold.open, "opened on a click").toBe(true);
  });

  it("leaves a short line open, a point under Other notes", () => {
    renderWithClient(<NoteReader note={note("update_call", "RFL: wants a regional role\n\nCall back on Friday.")} />);
    expect(screen.getByText("Call back on Friday.").tagName).toBe("LI");
    expect(screen.getByRole("heading", { name: "Other notes" })).toBeTruthy();
    expect(document.querySelector("details")).toBeNull();
  });

  it("leaves long words open where they tag someone, who came to read just that (1.307.1)", () => {
    const tagged = { ...note("update_call", `RFL: wants a regional role\n\nAsk @Mei Tan about it. ${spoken}`), mentions: [{ id: "usr_2", name: "Mei Tan" }] };
    renderWithClient(<NoteReader note={tagged} />);
    expect(document.querySelector("details")).toBeNull();
    expect(screen.getByText("@Mei Tan").tagName).toBe("MARK");
    cleanup();
    renderWithClient(<NoteReader note={{ ...tagged, body: `RFL: ask @Mei Tan first\n\n${spoken}` }} />);
    expect(document.querySelector("details"), "tagged above, not in them").toBeTruthy();
  });

  it("leaves the points the AI sorted open, however many they are (1.307.1)", () => {
    const points = spoken.split(". ").map((s) => `- ${s}`).join("\n");
    renderWithClient(<NoteReader note={note("screening", `RFL: wants a regional role\n\nMet at a fair\n${points}`)} />);
    expect(points.length).toBeGreaterThan(FOLD_AT);
    expect(document.querySelector("details")).toBeNull();
    expect(screen.getByRole("heading", { name: "Other notes" }).nextElementSibling?.children).toHaveLength(4);
  });

  it("folds a whole call as recorded", () => {
    renderWithClient(<NoteReader note={note("transcript", `${spoken}\n${spoken}`)} />);
    const fold = screen.getByText("The whole call, as recorded").closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
  });

  it("keeps an answer's further lines with it, and folds only long other notes", () => {
    const long = "x ".repeat(FOLD_AT);
    const runs = callRuns(callLines(`RFL: regional\n${long}\nNotice: 1 month\n\nfirst words\nmore words`));
    expect(runs.map((r) => [r.label, r.lines.length, r.long])).toEqual([["RFL", 2, false], ["Notice", 1, false], [null, 2, false]]);
    const other = callRuns(callLines(`RFL: regional\n\n${long}`));
    expect(other.map((r) => [r.label, r.long])).toEqual([["RFL", false], [null, true]]);
  });

  it("shows a sorted answer of several lines in full, never as other notes", () => {
    renderWithClient(<NoteReader note={note("screening", `RFL: wants a regional role\n${spoken}\n${spoken}`)} />);
    expect(screen.queryByText("Other notes")).toBeNull();
    expect(screen.getAllByText(spoken)).toHaveLength(2);
    expect(screen.getAllByText("RFL"), "its label once, not on every line").toHaveLength(1);
  });

  it("opens the fold holding what Activity is searched for", () => {
    renderWithClient(<NoteReader note={note("screening", `RFL: wants a regional role\n\n${spoken}`)} found="payroll" />);
    expect((screen.getByText("Other notes").closest("details") as HTMLDetailsElement).open).toBe(true);
    cleanup();
    renderWithClient(<NoteReader note={note("transcript", `${spoken}\n${spoken}`)} found="interviews" />);
    expect((screen.getByText("The whole call, as recorded").closest("details") as HTMLDetailsElement).open).toBe(true);
  });
});
