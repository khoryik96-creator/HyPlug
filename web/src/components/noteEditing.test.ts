import { describe, expect, it } from "vitest";

import { ApiError, type Note } from "../api/client";
import { describe as sentence } from "./activityText";
import { type CallList, callNote } from "./CallItems";
import {
  callListOf, callPartsOf, editedLine, lacks, mayDelete, mayEdit, refusedTip, sectionsNotReadText, sectionsOfNote, writtenAsText,
} from "./noteEditing";
import { fieldHelpers } from "./useFieldSettings";

const items = [{ key: "interest", label: "Interest and motivation" }, { key: "interviews", label: "Interviews and offers elsewhere" },
  { key: "next_steps", label: "Next steps" }];

describe("a call's note read back into its sections", () => {
  it("gives back exactly the note it was written as", () => {
    const bodies = [
      callNote(items, { interest: "Keen", next_steps: "Call back on Monday" }, "Asked about Penang"),
      callNote(items, { interviews: "Final round\n\nat a bank", next_steps: "Tuesday" }, ""),
      "Interviews and offers elsewhere: Final round\n\nat a bank\nNext steps: Tuesday", // as kept before 1.307.1
      callNote(items, {}, "Only other notes: with a colon"),
      callNote(items, { next_steps: "Notice: 1 month\nOld section: kept" }, "More\n\nand more"),
      "Interest and motivation: Keen\nA section hidden since: still here\nNext steps: Monday",
      "Plain text, written before sections",
    ];
    for (const body of bodies) {
      const p = callPartsOf(body, items);
      expect(callNote(items, p.answers, p.other), body).toBe(body);
    }
  });

  it("keeps an answer's lines together under its label, a blank line typed between them left out (1.307.1)", () => {
    const answers = { interviews: "Final round\n\n- at a bank\n  \n\n- on Monday\n", next_steps: "Tuesday" };
    const body = callNote(items, answers, "Asked about Penang\n\nLikes tea");
    expect(body).toBe("Interviews and offers elsewhere: Final round\n- at a bank\n- on Monday\nNext steps: Tuesday\n\nAsked about Penang\n\nLikes tea");
    expect(callPartsOf(body, items)).toEqual({ held: "", answers: { interviews: "Final round\n- at a bank\n- on Monday", next_steps: "Tuesday" }, other: "Asked about Penang\n\nLikes tea" });
  });

  it("finds each section's answer and the other notes", () => {
    expect(callPartsOf("Interest and motivation: Keen\nNext steps: Call back\non Monday\n\nAsked about Penang", items))
      .toEqual({ held: "", answers: { interest: "Keen", next_steps: "Call back\non Monday" }, other: "Asked about Penang" });
    expect(callPartsOf("Call on 8 Dec 2026 by Hafiz\n\nNext steps: Monday", items))
      .toEqual({ held: "Call on 8 Dec 2026 by Hafiz\n\n", answers: { next_steps: "Monday" }, other: "" });
  });

  it("finds each section's answer wherever it stands: the company moved its sections, or the writer does not see its order", () => {
    const body = "Next steps: Monday\nat 10\nInterest and motivation: Keen\nNext steps: said again\n\nAsked about Penang";
    const parts = callPartsOf(body, items);
    expect(parts).toEqual({ held: "", answers: { next_steps: "Monday\nat 10", interest: "Keen\nNext steps: said again" }, other: "Asked about Penang" });
    expect(callNote(items, parts.answers, parts.other), "saved in the list's order, nothing lost")
      .toBe("Interest and motivation: Keen\nNext steps: said again\nNext steps: Monday\nat 10\n\nAsked about Penang");
  });
});

const note = (over: Partial<Note>): Note => ({ id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "general", body: "x", sensitive: false,
  authorId: "usr_me", authorName: "Aina", createdAt: "2026-12-01T00:00:00Z", mentions: [], attendees: [], version: 1, ...over });

describe("who may edit which note", () => {
  const ROLE = ["notes:read", "notes:create", "notes:update", "notes:delete"] as const; // a recruiter by default
  it("is its writer with Edit notes, anyone with Edit anyone's notes too; never a kept call or WhatsApp messages", () => {
    expect(mayEdit(note({}), "usr_me", [...ROLE])).toBe(true);
    expect(mayEdit(note({}), "usr_other", [...ROLE]), "someone else's").toBe(false);
    expect(mayEdit(note({}), "usr_other", [...ROLE, "notes.any:update"])).toBe(true);
    expect(mayEdit(note({}), "usr_other", [...ROLE, "notes.any:delete"]), "deleting anyone's is not editing them").toBe(false);
    expect(mayEdit(note({}), "usr_me", ["notes:read", "notes:create", "notes:delete"]), "no Edit notes: not even their own").toBe(false);
    expect(mayEdit(note({}), "usr_other", ["notes:read", "notes.any:update"]), "anyone's goes with Edit notes").toBe(false);
    expect(mayEdit(note({ kind: "transcript" }), "usr_me", [...ROLE, "notes.any:update"])).toBe(false);
    expect(mayEdit(note({ kind: "whatsapp" }), "usr_me", [...ROLE, "notes.any:update"])).toBe(false);
  });

  it("deletes apart from editing: its writer with Delete notes, anyone with Delete anyone's notes too", () => {
    expect(mayDelete(note({}), "usr_me", [...ROLE])).toBe(true);
    expect(mayDelete(note({}), "usr_other", [...ROLE]), "someone else's").toBe(false);
    expect(mayDelete(note({}), "usr_other", [...ROLE, "notes.any:delete"])).toBe(true);
    expect(mayDelete(note({}), "usr_other", [...ROLE, "notes.any:update"]), "may edit anyone's, delete none").toBe(false);
    expect(mayDelete(note({}), "usr_me", ["notes:read", "notes:create", "notes:update"]), "edit, but not delete").toBe(false);
    expect(lacks("delete", note({}), "usr_me", ["notes:update"])).toBe("notes:delete");
    expect(lacks("edit", note({}), "usr_other", [...ROLE])).toBe("notes.any:update");
    expect(lacks("edit", note({}), "usr_me", [...ROLE])).toBeNull();
  });

  it("greys out Edit and Delete on their own note when their role may not, saying which permission to ask for", () => {
    const noEdit = ["notes:read", "notes:create", "notes:delete"] as const;
    expect(refusedTip("edit", note({}), "usr_me", [...noEdit])).toBe("Your role can't edit notes. An admin can allow it in Settings › Roles & access (Edit notes).");
    expect(refusedTip("delete", note({}), "usr_me", ["notes:read", "notes:create", "notes:update"])).toBe("Your role can't delete notes. An admin can allow it in Settings › Roles & access (Delete notes).");
    expect(refusedTip("edit", note({}), "usr_other", [...noEdit]), "someone else's: no Edit, as before").toBeNull();
    expect(refusedTip("edit", note({}), "usr_other", [...noEdit, "notes.any:update"]), "anyone's but no Edit notes").toContain("(Edit notes)");
    expect(refusedTip("edit", note({}), "usr_me", [...ROLE]), "may").toBeNull();
    expect(refusedTip("edit", note({ kind: "transcript" }), "usr_me", [...noEdit]), "a kept call is never edited").toBeNull();
    expect(refusedTip("edit", note({}), "usr_me", ["notes:read"]), "a role that writes no notes: nothing to say").toBeNull();
  });

  it("says why a call shows the sections it was written in, never asking for Settings to edit it", () => {
    const refused = new ApiError({ error: { code: "FORBIDDEN", message: "No", requestId: "req_1", details: { permission: "settings:read" } } });
    expect(sectionsNotReadText(refused)).toBe("Shown in the sections it was written in, as your role doesn't see the company's call sections. Nothing in it is lost.");
    expect(sectionsNotReadText(new Error("offline"))).toBe("The company's call sections did not load, so this call shows the sections it was written in. Nothing in it is lost.");
  });

  it("reads the sections a call was written in off its note when the company's are not known, giving it back as it was", () => {
    const builtIn = [{ key: "rfl", label: "RFL" }, { key: "lf", label: "LF" }];
    const body = "Call on 8 Dec 2026 by Hafiz\n\nReason for leaving: no growth\nsince the merger\nLooking for: regional role\nRFL: same\n\nOpen to Penang";
    const sections = sectionsOfNote(body, builtIn);
    expect(sections.map((s) => s.label), "the company's, as written, then HyPlug's own it has not").toEqual(["Reason for leaving", "Looking for", "RFL", "LF"]);
    expect(sections.find((s) => s.label === "RFL")?.key, "HyPlug's own keep their key").toBe("rfl");
    const parts = callPartsOf(body, sections);
    expect(parts.answers).toEqual({ "written:Reason for leaving": "no growth\nsince the merger", "written:Looking for": "regional role", rfl: "same" });
    expect(parts.other).toBe("Open to Penang");
    expect(parts.held + callNote(sections, parts.answers, parts.other), "nothing lost or moved").toBe(body);
    expect(sectionsOfNote("Wants a team of 4, at 10:30 we spoke", builtIn), "no sections: HyPlug's own").toEqual(builtIn);
    expect(sectionsOfNote("RFL: two reasons\n- Pay: too low\n• Team: too small", builtIn), "points in a list are no sections").toEqual(builtIn);
  });

  describe.each<CallList>(["screening_call", "reference_check", "contact_bd_call", "contact_update_call", "candidate_update_call",
    "candidate_internal_interview", "contact_client_meeting"])("%s in HyPlug's own sections, the company's not read", (list) => {
    const own = fieldHelpers(undefined).options(list);
    const all = Object.fromEntries(own.map((o, i) => [o.key, `answer ${String(i + 1)}`]));

    it("opens each answer in its own box, however long the section's name", () => {
      const body = callNote(own, all, "Open to Penang");
      expect(sectionsOfNote(body, own)).toEqual(own);
      expect(callPartsOf(body, sectionsOfNote(body, own))).toEqual({ held: "", answers: all, other: "Open to Penang" });
    });

    it("keeps HyPlug's order when only some are filled in, so one added later saves as if written so at once", () => {
      for (const only of own) {
        const written = callNote(own, { [only.key]: "answer" }, "");
        const sections = sectionsOfNote(written, own);
        expect(sections, only.label).toEqual(own);
        const saved = callNote(sections, { ...callPartsOf(written, sections).answers, ...Object.fromEntries(own.filter((o) => o !== only).map((o) => [o.key, "added"])) }, "");
        expect(callPartsOf(saved, own).answers, "as someone who sees the company's sections opens it").toEqual(
          Object.fromEntries(own.map((o) => [o.key, o === only ? "answer" : "added"])));
      }
    });
  });

  it("reads the company's own names up to the 100 characters Settings takes, starting with anything", () => {
    const names = ["What they want in the next role (scope, team, place)", "2. Notice and start date", "薪资期望", "N".repeat(100)];
    const theirs = names.map((label, i) => ({ key: `written:${label}`, label, answer: `answer ${String(i + 1)}` }));
    const body = theirs.map((s) => `${s.label}: ${s.answer}`).join("\n");
    const sections = sectionsOfNote(body, []);
    expect(sections.map((s) => s.label)).toEqual(names);
    expect(callPartsOf(body, sections).answers).toEqual(Object.fromEntries(theirs.map((s) => [s.key, s.answer])));
    expect(sectionsOfNote(`RFL: pay\n${"N".repeat(101)}: a long line`, []).map((s) => s.label), "no name is longer").toEqual(["RFL"]);
  });

  it("puts one to fill in after every line of the section before it, so none moves under it", () => {
    const body = "Interest and motivation: Keen\nPay now: 1 bonus a year\nNext steps: Monday";
    const sections = sectionsOfNote(body, items);
    expect(sections.map((s) => s.label)).toEqual(["Interest and motivation", "Pay now", "Interviews and offers elsewhere", "Next steps"]);
    const saved = callNote(sections, { ...callPartsOf(body, sections).answers, interviews: "None" }, "");
    expect(callPartsOf(saved, items).answers).toEqual({ interest: "Keen\nPay now: 1 bonus a year", interviews: "None", next_steps: "Monday" });
  });

  it("opens each call in the sections it was written in", () => {
    expect(callListOf({ kind: "update_call", subjectType: "candidate" })).toBe("candidate_update_call");
    expect(callListOf({ kind: "update_call", subjectType: "contact" })).toBe("contact_update_call");
    expect(callListOf({ kind: "client_meeting", subjectType: "contact" })).toBe("contact_client_meeting");
    expect(callListOf({ kind: "screening", subjectType: "candidate" })).toBe("screening_call");
    expect(callListOf({ kind: "general", subjectType: "candidate" })).toBeNull();
    expect(callListOf({ kind: "call", subjectType: "candidate" }), "a note of a call is text").toBeNull();
  });

  it("edits a screening or reference note written as text, or with tags, as its text; other calls in their sections", () => {
    const sections = "Interest and motivation: Keen\n\nAsked about Penang";
    const tagged = [{ id: "usr_ben", name: "Ben Lee" }];
    expect(writtenAsText({ kind: "screening", body: sections, mentions: [] }, items)).toBe(false);
    expect(writtenAsText({ kind: "screening", body: sections, mentions: tagged }, items), "its tags kept and changed").toBe(true);
    expect(writtenAsText({ kind: "reference", body: "Current role and reason for leaving: Lead", mentions: [] }, items)).toBe(true);
    expect(writtenAsText({ kind: "update_call", body: "Only other notes", mentions: [] }, items), "written on its call page only").toBe(false);
  });
});

describe("an edited note", () => {
  it("says who edited it and the day", () => {
    const now = new Date("2026-12-09T10:00:00");
    expect(editedLine(note({}), now)).toBeNull();
    expect(editedLine(note({ editedAt: "2026-12-09T03:00:00", editedBy: { id: "usr_a", name: "Aisyah Rahman" } }), now)).toBe("Edited 9 Dec by Aisyah");
    expect(editedLine(note({ editedAt: "2025-11-24T03:00:00", editedBy: { id: "usr_a", name: "Aisyah" } }), now)).toBe("Edited 24 Nov 2025 by Aisyah");
  });

  it("is said in the record's Activity by its parts, never its words", () => {
    const entry = { action: "note.updated", changes: { noteId: "note_1", kind: "update_call", changed: ["body", "attendees"] } };
    expect(sentence(entry)).toBe("edited an update call (what was written, who joined)");
    expect(sentence({ ...entry, changes: { kind: "general", changed: ["mentions"] } })).toBe("edited a note (who is tagged)");
    expect(sentence({ ...entry, changes: { kind: "internal_interview", changed: ["body"] } })).toBe("edited an internal interview (what was written)");
    expect(sentence({ ...entry, changes: { kind: "general", changed: ["body", "reminders"], reminders: ["2026-12-20"] } }), "/date while editing (1.184.1)")
      .toBe("edited a note (what was written, a reminder on 20 Dec 2026)");
    expect(sentence({ ...entry, changes: { kind: "general", changed: ["reminders"], reminders: ["2026-12-20", "2027-01-04"] } }))
      .toBe("edited a note (reminders on 20 Dec 2026, 4 Jan 2027)");
    expect(sentence({ ...entry, changes: { kind: "call", changed: ["outcome"], outcome: { from: "call_back", to: "interested" } } }), "a call's outcome (1.195.0)")
      .toBe("edited a call (how it ended: Call back to Interested)");
    expect(sentence({ ...entry, changes: { kind: "call", changed: ["outcome"], outcome: { from: "no_answer", to: null } } }))
      .toBe("edited a call (how it ended: No answer to none)");
  });
});
