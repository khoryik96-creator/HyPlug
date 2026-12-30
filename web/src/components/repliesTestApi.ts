// Made-up notes with replies, for the tests of what is said under a note.
import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";

import { api, type Note, type Permission, type Schemas } from "../api/client";
import { ok } from "../test-utils";

export type Reply = Schemas["NoteReply"];
export const ME = "usr_01aina0000000000000000000a", BEN = "usr_01team00000000000000000001", FARAH = "usr_01team00000000000000000004";
export const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
/** Aina (signed in), Ben, and Farah, who may not read sensitive notes. */
export const TEAM = [{ id: ME, name: "Aina Yusof", seesSensitive: true }, { id: BEN, name: "Ben Tan", seesSensitive: true }, { id: FARAH, name: "Farah Aziz", seesSensitive: false }];
export const COMPANY = "comp_01jbz6w0m0k8q9x2r3s4t5v6w7";
/** What a recruiter may do by default. */
export const MAY: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete"];

export const noteOf = (id: string, body: string, over: Partial<Note> = {}): Note => ({
  id, subjectType: "company", subjectId: COMPANY, kind: "general", body, sensitive: false, authorId: BEN, authorName: "Ben Tan",
  createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 1, ...over });
export const replyOf = (id: string, body: string, over: Partial<Reply> = {}): Reply => ({
  id, body, authorId: BEN, authorName: "Ben Tan", createdAt: "2026-12-02T10:00:00Z", mentions: [], version: 1, ...over });

/** Answers what the notes' pages ask, from `held` as it is then. */
export function serveNotes(held: { notes: Note[]; calls?: unknown[] }) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [...held.notes], hiddenSensitive: 0 } : path === "/v1/notes/mentionable" ? { items: TEAM } : path === "/v1/me" ? { user: { id: ME } }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: held.calls ?? [] } : { items: [] }))) as never);
}

/** Types in a box as a person does, the caret at its end. */
export function typeIn(box: HTMLTextAreaElement, value: string) {
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value } });
  box.setSelectionRange(value.length, value.length);
  fireEvent.select(box);
}

/** The words of the replies shown, top to bottom. */
export const said = () => screen.getAllByRole("listitem").filter((li) => li.classList.contains("reply")).map((li) => li.querySelector(".reply-body")?.textContent);
