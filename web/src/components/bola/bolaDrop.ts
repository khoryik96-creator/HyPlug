import type { DragEvent as ReactDragEvent } from "react";

import type { Schemas } from "../../api/client";
import { ROWS_TYPE } from "../folders/useFolders";
import { recordOf } from "../openRecords";

// A record dropped on Bola (1.225.0): a candidate, a CV, a job, a company or a
// contact, dragged onto the ball or the open chat. Bola asks one fixed question
// about it, with only the record's id as context: the server reads it as the
// recruiter may see it. Pure: unit tested.

/** What the grips beside record names carry: JSON {kind, id, candidateId?, label?}. */
export const RECORD_TYPE = "application/x-hyplug-record";

export type DroppedKind = "candidate" | "job" | "company" | "contact" | "document";
/** label: the name shown on the page, kept in this browser for the "Dropped:" chip (never sent). */
export type Dropped = { kind: DroppedKind; id: string; candidateId?: string; label?: string };
/** A drop handed to the chat: the record to ask about, or a note on why nothing was asked. */
export type DropAsk = { nonce: number; rec: Dropped } | { nonce: number; note: string };
/**
 * The context sent with a dropped question: exactly one record, marked dropped
 * (1.241.0) so the server remembers it: "her", "them" or "the one I dropped"
 * mean it in later questions. Typed questions send none.
 */
export type About = ({ candidateId: string; documentId?: string } | { onScreen: Schemas["AssistantOnScreen"] }) & { dropped: true };

export const MANY_NOTE = "Drop one candidate, CV, job, company or contact at a time.";
export const NOT_RECORD_NOTE = "Bola takes HyPlug records only.";
export const AI_OFF_NOTE = "The AI is off, so Bola cannot read what you dropped.";

const PREFIX: Record<DroppedKind, string> = { candidate: "cand_", job: "jo_", company: "comp_", contact: "cont_", document: "doc_" };
const ID = /^[a-z]+_[0-9a-z]+$/;
const kindOf = (id: string): DroppedKind | null =>
  ID.test(id) ? ((Object.keys(PREFIX) as DroppedKind[]).find((k) => id.startsWith(PREFIX[k])) ?? null) : null;

/** How the "Dropped:" chip names a record without a label. */
export const KIND_WORD: Record<DroppedKind, string> = { candidate: "candidate", document: "CV", job: "job", company: "company", contact: "contact" };

/** The fixed questions: their wording picks what the server reads (keep "this candidate" / "this CV"). */
export const DROP_QUESTION: Record<DroppedKind, string> = {
  candidate: "Summarise this candidate and match them to my open jobs",
  document: "Summarise this CV and match this candidate to my open jobs",
  job: "Find candidates for this job",
  company: "How are we doing with this client?",
  contact: "What roles is this contact hiring for?",
};

/** Whether a drag carrying these types may be a record (files and plain text alone are not). */
export function mayDrop(types: readonly string[] | DOMStringList): boolean {
  const list = Array.from(types as ArrayLike<string>);
  return list.includes(RECORD_TYPE) || list.includes("text/uri-list") || list.includes(ROWS_TYPE);
}

type Data = { types: readonly string[] | DOMStringList; getData: (type: string) => string };

/** The record dropped, "many" for several folder rows, or null for anything else. Never reads text/plain or text/html. */
export function droppedRecord(dt: Data, origin: string): Dropped | "many" | null {
  const types = Array.from(dt.types as ArrayLike<string>);
  if (types.includes(RECORD_TYPE)) return ownRecord(dt.getData(RECORD_TYPE));
  if (types.includes(ROWS_TYPE)) {
    let ids: unknown;
    try { ids = JSON.parse(dt.getData(ROWS_TYPE)); } catch { return null; }
    if (!Array.isArray(ids) || ids.length === 0) return null;
    if (ids.length > 1) return "many";
    const id: unknown = ids[0];
    const kind = typeof id === "string" ? kindOf(id) : null;
    return typeof id === "string" && kind && kind !== "document" ? { kind, id } : null;
  }
  if (!types.includes("text/uri-list")) return null;
  for (const line of dt.getData("text/uri-list").split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith("#")) continue;
    let url: URL;
    try { url = new URL(l); } catch { continue; }
    if (url.origin !== origin) return null;
    const r = recordOf(url.hash);
    if (!r) return null;
    const id = r.href.slice(r.href.lastIndexOf("/") + 1);
    return { kind: r.kind, id };
  }
  return null;
}

function ownRecord(raw: string): Dropped | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (typeof v !== "object" || v === null) return null;
  const { kind, id, candidateId, label } = v as Record<string, unknown>;
  if (typeof id !== "string" || typeof kind !== "string" || kindOf(id) !== kind) return null;
  const rec: Dropped = { kind, id, ...(typeof label === "string" && label.trim() ? { label: label.trim().slice(0, 120) } : {}) };
  if (rec.kind !== "document") return rec;
  return typeof candidateId === "string" && kindOf(candidateId) === "candidate" ? { ...rec, candidateId } : null;
}

/** The question Bola asks about a dropped record, and the one context sent with it. */
export function askFor(rec: Dropped): { question: string; about: About } {
  const question = DROP_QUESTION[rec.kind];
  switch (rec.kind) {
    case "candidate": return { question, about: { candidateId: rec.id, dropped: true } };
    case "document": return { question, about: { candidateId: rec.candidateId ?? "", documentId: rec.id, dropped: true } };
    case "job": case "company": case "contact": return { question, about: { onScreen: { type: rec.kind, id: rec.id }, dropped: true } };
  }
}

/** Makes an element a drag source for Bola: the record, and its address as a link (href: its hash, "#/candidates/…"). */
export function dragRecord(rec: Dropped, href: string): { draggable: true; onDragStart: (e: ReactDragEvent) => void } {
  return {
    draggable: true,
    onDragStart: (e) => {
      const url = new URL(href, window.location.href).href;
      e.dataTransfer.setData(RECORD_TYPE, JSON.stringify(rec));
      e.dataTransfer.setData("text/uri-list", url);
      e.dataTransfer.setData("text/plain", url);
      e.dataTransfer.effectAllowed = "copy";
    },
  };
}
