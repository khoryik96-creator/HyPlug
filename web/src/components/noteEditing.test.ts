import { describe, expect, it } from "vitest";

import { ApiError, type Note } from "../api/client";
import { describe as sentence } from "./activityText";
import { callNote } from "./CallItems";
import { callListOf, callPartsOf, editedLine, mayDelete, mayEdit, notAllowedText, sectionsNotReadText, writtenAsText } from "./noteEditing";

const items = [{ key: "interest", label: "Interest and motivation" }, { key: "interviews", label: "Interviews and offers elsewhere" },
  { key: "next_steps", label: "Next steps" }];

describe("a call's note read back into its sections", () => {
  it("gives back exactly the note it was written as", () => {
    const bodies = [
      callNote(items, { interest: "Keen", next_steps: "Call back on Monday" }, "Asked about Penang"),
      callNote(items, { interviews: "Final round\n\nat a bank", next_steps: "Tuesday" }, ""),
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

  it("finds each section's answer and the other notes", () => {
    expect(callPartsOf("Interest and motivation: Keen\nNext steps: Call back\non Monday\n\nAsked about Penang", items))
      .toEqual({ held: "", answers: { interest: "Keen", next_steps: "Call back\non Monday" }, other: "Asked about Penang" });
    expect(callPartsOf("Call on 8 Dec 2026 by Hafiz\n\nNext steps: Monday", items))
      .toEqual({ held: "Call on 8 Dec 2026 by Hafiz\n\n", answers: { next_steps: "Monday" }, other: "" });
    expect(callPartsOf("Next steps: Monday\nInterest and motivation: out of order", items).answers,
      "sections in the list's order only").toEqual({ next_steps: "Monday\nInterest and motivation: out of order" });
  });
});

const note = (over: Partial<Note>): Note => ({ id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "general", body: "x", sensitive: false,
  authorId: "usr_me", authorName: "Aina", createdAt: "2026-12-01T00:00:00Z", mentions: [], attendees: [], version: 1, ...over });

describe("who may edit which note", () => {
  it("is its writer, or a role that edits anyone's (Edit notes); never a kept call or WhatsApp messages", () => {
    expect(mayEdit(note({}), "usr_me", ["notes:create"])).toBe(true);
    expect(mayEdit(note({}), "usr_other", ["notes:create"])).toBe(false);
    expect(mayEdit(note({}), "usr_other", ["notes:create", "notes.any:update"])).toBe(true);
    expect(mayEdit(note({}), "usr_other", ["notes:create", "notes.any:delete"]), "deleting anyone's is not editing them").toBe(false);
    expect(mayEdit(note({}), "usr_me", ["notes:read"]), "a role that may not write notes").toBe(false);
    expect(mayEdit(note({ kind: "transcript" }), "usr_me", ["notes:create", "notes.any:update"])).toBe(false);
    expect(mayEdit(note({ kind: "whatsapp" }), "usr_me", ["notes:create", "notes.any:update"])).toBe(false);
  });

  it("offers Delete only to a role that deletes anyone's (Delete notes) and writes notes: editing is apart", () => {
    expect(mayDelete(["notes:create", "notes.any:delete"])).toBe(true);
    expect(mayDelete(["notes:create", "notes.any:update"]), "may edit anyone's, delete none").toBe(false);
    expect(mayDelete(["notes:create"]), "a recruiter by default").toBe(false);
    expect(mayDelete(["notes:read", "notes.any:delete"]), "the server asks for Write notes too").toBe(false);
  });

  it("names the permission to ask an admin for when the server refused for the role, and nothing else", () => {
    const refused = (permission?: string) => new ApiError({ error: { code: "FORBIDDEN", message: "No", requestId: "req_1", ...(permission ? { details: { permission } } : {}) } });
    expect(notAllowedText(refused("notes.any:update"), "edit")).toBe("Your role can't edit this note. An admin can allow it in Settings › Roles & access (Edit notes).");
    expect(notAllowedText(refused("notes.any:delete"), "delete")).toBe("Your role can't delete this note. An admin can allow it in Settings › Roles & access (Delete notes).");
    expect(notAllowedText(refused("notes:create"), "edit")).toBe("Your role can't edit this note. An admin can allow it in Settings › Roles & access (Write notes).");
    expect(notAllowedText(refused(), "delete"), "another refusal: shown as the server says it").toBeNull();
    expect(notAllowedText(refused("documents:delete"), "delete")).toBeNull();
    expect(notAllowedText(new ApiError({ error: { code: "CONFLICT_STALE_VERSION", message: "x", requestId: "r" } }), "edit")).toBeNull();
    expect(notAllowedText(null, "edit")).toBeNull();
  });

  it("says why a call opens in HyPlug's own sections: refused for the role, or not loaded", () => {
    const refused = new ApiError({ error: { code: "FORBIDDEN", message: "No", requestId: "req_1", details: { permission: "settings:read" } } });
    expect(sectionsNotReadText(refused)).toContain("Your role can't see the company's call sections");
    expect(sectionsNotReadText(refused)).toContain("Settings › Roles & access");
    expect(sectionsNotReadText(new Error("offline"))).toBe("The company's call sections did not load, so this call opens in HyPlug's own. Nothing in it is lost.");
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
