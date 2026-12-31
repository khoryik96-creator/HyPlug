// A call's notes read like its summary (1.307.1; the owner: "doesnt look organized, make it look more organized maybe
// put the points below"): each heading on its own line, all said under it as bullets below.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { renderWithClient } from "../test-utils";
import { CallQA } from "./callLines";
import { CallSummary } from "./CallSummary";
import { NoteReader, NoteRow } from "./TimelineParts";

afterEach(() => { cleanup(); });

const note = (kind: Schemas["NoteKind"], body: string, more: Partial<Schemas["Note"]> = {}): Schemas["Note"] => ({
  id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina",
  createdAt: "2026-12-11T02:00:00Z", mentions: [], attendees: [], version: 1, ...more,
});
/** What is drawn, a line each: "# heading", "- point", "1. numbered", or words under no heading as they are. */
const drawn = (body: string) => {
  renderWithClient(<CallQA body={body} />);
  const lines = [...document.querySelectorAll(".call-notes h4, .call-notes li, .call-notes p")].map((e) =>
    `${e.tagName === "H4" ? "# " : e.tagName === "LI" && !e.classList.contains("numbered") ? "- " : ""}${e.textContent}`);
  cleanup();
  return lines;
};

describe("a call's notes", () => {
  it("have each heading on its own line, what was typed and the AI's points as bullets below", () => {
    expect(drawn("RFL: The drive takes 90 minutes each way\n- The night shift closes in March.\n- Runs the month-end close: yes, with two juniors\nNP: - Two months\n- One if she uses her leave\n\nPrefers calls after 6 pm")).toEqual([
      "# RFL", "- The drive takes 90 minutes each way", "- The night shift closes in March.", "- Runs the month-end close: yes, with two juniors",
      "# NP", "- Two months", "- One if she uses her leave", "# Other notes", "- Prefers calls after 6 pm",
    ]);
  });

  it("are drawn as the call's own summary is, in the same box", () => {
    const sections: Schemas["CallSummary"]["sections"] = [{ heading: "situation", points: ["Leads a team of six", "Reports abroad"] }, { heading: "wants", points: ["A role in Shah Alam"] }];
    renderWithClient(<CallSummary noteId="note_1" summary={{ status: "done", sections }} permissions={[]} inEditor />);
    const parts = () => [...document.querySelectorAll(".call-summary > .call-summary-part")].map((p) => p.outerHTML);
    const summary = parts();
    expect(summary).toHaveLength(2);
    cleanup();
    renderWithClient(<NoteReader note={note("screening", "Situation: Leads a team of six\n- Reports abroad\nWhat they want: - A role in Shah Alam")} />);
    expect(parts()).toEqual(summary);
  });

  it("take the mark a point was written with away, whatever it is, but never a minus or a number", () => {
    expect(drawn("Offers: * one\n• two\n– three\n-four\n-5% on the rate\n1. keen\n2) wants a call\n-")).toEqual([
      "# Offers", "- one", "- two", "- three", "- four", "- -5% on the rate", "1. keen", "2) wants a call",
    ]);
  });

  it("stay under their heading below a point left empty", () => {
    expect(drawn("RFL: a new manager\n-\n- a long way to work\n\n•\nCall on Friday")).toEqual(["# RFL", "- a new manager", "- a long way to work", "# Other notes", "- Call on Friday"]);
  });

  it("have a label alone on its line as the heading of what is below it; with nothing there it is a line", () => {
    expect(drawn("RFL:\n\n- a new manager\n- a long way to work\nLF :\n- Shah Alam\nNext steps:")).toEqual(["# RFL", "- a new manager", "- a long way to work", "# LF", "- Shah Alam", "- Next steps:"]);
    expect(drawn("RFL: a new manager\nNext steps:\n\n- Call on Friday")).toEqual(["# RFL", "- a new manager", "# Next steps", "- Call on Friday"]);
  });

  it("name as Other notes only what stands last, after the answers; words elsewhere stay as written", () => {
    expect(drawn("Called at noon.\n\nRFL: a new manager\n\nHe will think about it.\n- Has two offers\n\nNP: 1 month\n-----\nCall on Friday")).toEqual([
      "Called at noon.", "# RFL", "- a new manager", "He will think about it.", "- Has two offers", "# NP", "- 1 month", "# Other notes", "- Call on Friday",
    ]);
    expect(drawn("Called, no answer.\n\nSent a message.")).toEqual(["Called, no answer.", "Sent a message."]);
  });

  it("are, under no heading, the lines written, numbered ones as a list, a blank line between them kept", () => {
    const after = (body: string) => { renderWithClient(<CallQA body={body} />); const gaps = [...document.querySelectorAll(".apart")].map((e) => e.textContent); cleanup(); return gaps; };
    expect(after("\nCalled, no answer.\nSent a message.\n\nHe wrote back.")).toEqual(["He wrote back."]);
    expect(after("Call on 8 Nov 2026 by Hafiz\n\nCalled, no answer.\n\n- one\n- two\n\n- three"), "none before the first").toEqual(["onetwo", "three"]);
    expect(drawn("Called twice.\n1. Voicemail: left a message\n2. No answer")).toEqual(["Called twice.", "1. Voicemail: left a message", "2. No answer"]);
  });
});

describe("the reader", () => {
  it("lays out a call that tags someone too, their name highlighted, and who held it in its header", () => {
    renderWithClient(<NoteReader note={note("screening", "Call on 8 Nov 2026 by Hafiz Osman\n\nRFL: Ask @Ben Lee first\n- Speaks Mandarin at work", { mentions: [{ id: "usr_2", name: "Ben Lee" }] })} />);
    const points = within(document.querySelector(".call-notes") as HTMLElement).getAllByRole("listitem");
    expect(points.map((p) => p.textContent)).toEqual(["Ask @Ben Lee first", "Speaks Mandarin at work"]);
    expect(points[0]?.querySelector("mark")?.textContent).toBe("@Ben Lee");
    expect(screen.getByText("by Hafiz Osman")).toBeTruthy();
  });

  it("lays out a reference check in its sections, and reads one typed as a text whole", () => {
    renderWithClient(<NoteReader note={note("reference", "Strengths: Calm at month end\nWould hire again: Yes")} />);
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Strengths", "Would hire again"]);
    cleanup();
    const long = "She was with us for four years and never missed a close. ".repeat(8).trim();
    renderWithClient(<NoteReader note={note("reference", `${long}\n\n${long}`)} />);
    expect(screen.getAllByText(long)).toHaveLength(2);
    expect(document.querySelector("details, .call-summary"), "not folded, and no box round a text").toBeNull();
  });

  it("starts the note's row in the list with its words, without the points' marks", () => {
    renderWithClient(<ul><NoteRow note={note("screening", "RFL: - A new manager\n- Two offers, 10 - 12 days old\n\n- Call on Friday")} chosen={false} linked={false} onChoose={() => undefined} /></ul>);
    expect(document.querySelector(".activity-preview")?.textContent).toBe("RFL: A new manager · Two offers, 10 - 12 days old · Call on Friday");
  });
});
