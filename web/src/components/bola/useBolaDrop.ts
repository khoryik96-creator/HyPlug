import { type DragEvent as ReactDragEvent, useEffect, useRef, useState } from "react";

import type { Schemas } from "../../api/client";
import { type About, AI_OFF_NOTE, askFor, type DropAsk, type Dropped, droppedRecord, KIND_WORD, MANY_NOTE, mayDrop, NOT_RECORD_NOTE } from "./bolaDrop";
import { onScreenPage } from "./bolaScreen";

/**
 * What a drop target takes: a record to ask about, or a note on why it was
 * refused; onFile (1.248.0): a file dropped on a company's page, read as its
 * benefits (anywhere else a file is left alone, as before).
 */
export type DropTake = { onRecord: (rec: Dropped) => void; onRefused: (note: string) => void; onFile?: (file: File) => void };

export const ONE_FILE_NOTE = "Drop one file at a time.";

/** Whether a drag carrying these types is a file Bola takes: on a company's page only. */
const takesFile = (types: readonly string[] | DOMStringList, onFile: unknown) =>
  !!onFile && Array.from(types as ArrayLike<string>).includes("Files") && onScreenPage()?.type === "company";
export type DropProps = {
  onDragEnter: (e: ReactDragEvent) => void; onDragOver: (e: ReactDragEvent) => void;
  onDragLeave: (e: ReactDragEvent) => void; onDrop: (e: ReactDragEvent) => void;
};

/**
 * Makes an element a drop target for records (1.225.0): the ball, or the open
 * chat. `over` is true while a drag that may be a record is above it (steady
 * across its child elements). A drop that may be a record is always taken, so
 * a link dropped on the chat's box is never typed in as an address; plain
 * text (or a file) is left alone, so text dragged into the box still lands there.
 * A file is taken on a company's page only (1.248.0), as its benefits to read.
 */
export function useBolaDrop({ onRecord, onRefused, onFile }: DropTake): { over: boolean; props: DropProps } {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const reset = () => { depth.current = 0; setOver(false); };
    document.addEventListener("dragend", reset);
    document.addEventListener("drop", reset);
    return () => { document.removeEventListener("dragend", reset); document.removeEventListener("drop", reset); };
  }, []);
  const mayTake = (types: readonly string[] | DOMStringList) => mayDrop(types) || takesFile(types, onFile);
  const props: DropProps = {
    onDragEnter: (e) => {
      if (!mayTake(e.dataTransfer.types)) return;
      e.preventDefault();
      depth.current += 1;
      setOver(true);
    },
    onDragOver: (e) => {
      if (!mayTake(e.dataTransfer.types)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: (e) => {
      if (!mayTake(e.dataTransfer.types)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop: (e) => {
      if (!mayTake(e.dataTransfer.types)) return; // text dragged into the box: typed in as usual
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      if (!mayDrop(e.dataTransfer.types)) { // a file, on a company's page
        const files = Array.from(e.dataTransfer.files);
        if (files.length === 1 && files[0]) onFile?.(files[0]);
        else onRefused(ONE_FILE_NOTE);
        return;
      }
      const rec = droppedRecord(e.dataTransfer, window.location.origin);
      if (rec === "many") onRefused(MANY_NOTE);
      else if (rec) onRecord(rec);
      else onRefused(NOT_RECORD_NOTE);
    },
  };
  return { over, props };
}

/** Whether a record is being dragged somewhere in HyPlug now: the ball grows to invite it. */
export function useRecordDragging(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const start = (e: DragEvent) => { if (e.dataTransfer && mayDrop(e.dataTransfer.types)) setDragging(true); };
    const stop = () => { setDragging(false); };
    document.addEventListener("dragstart", start);
    document.addEventListener("dragend", stop);
    document.addEventListener("drop", stop);
    return () => {
      document.removeEventListener("dragstart", start);
      document.removeEventListener("dragend", stop);
      document.removeEventListener("drop", stop);
    };
  }, []);
  return dragging;
}

// The "Dropped:" chips, by answer id, as dropped in this tab (with the name
// shown on the page); after a reload they come from the server's dropped.
const chips = new Map<string, string>();

type Answer = Schemas["AssistantAnswer"];

/**
 * Asks the chat's question about a record dropped (1.225.0), once per drop
 * (a nonce, so StrictMode's second run asks nothing), as soon as the AI's
 * state is known and the chat is not busy, then says it is done (settled:
 * asked or failed), so the next drop waiting is asked (1.241.0). With the AI
 * off nothing is sent, and a note stays: neither is ever done.
 */
export function useDroppedAsk(dropped: DropAsk | null | undefined, { known, enabled, busy, ask, done }: {
  known: boolean; enabled: boolean; busy: boolean;
  ask: (q: { question: string; about: About }, asked: (answerId: string) => void, settled: () => void) => void;
  done?: () => void;
}): { note: string | null; chip: (a: Answer) => string | undefined } {
  const handled = useRef(0);
  const [, setChipped] = useState(0);
  const rec = dropped && "rec" in dropped ? dropped.rec : null;
  const nonce = dropped?.nonce ?? 0;
  useEffect(() => {
    if (!rec || handled.current === nonce || !known || busy) return;
    handled.current = nonce;
    if (!enabled) return;
    ask(askFor(rec), (id) => { chips.set(id, rec.label ?? KIND_WORD[rec.kind]); setChipped((n) => n + 1); }, () => { done?.(); });
  }, [rec, nonce, known, enabled, busy, ask, done]);
  const note = !dropped ? null : "note" in dropped ? dropped.note : known && !enabled ? AI_OFF_NOTE : null;
  return { note, chip: (a) => chips.get(a.id) ?? droppedChip(a) };
}

/** The chip of an answer from the server's dropped: a candidate's name from its people, else the kind's word. */
function droppedChip(a: Answer): string | undefined {
  const d = a.dropped;
  if (!d) return undefined;
  if (d.kind === "candidate") return a.people.find((p) => p.candidateId === d.id)?.name ?? KIND_WORD.candidate;
  return KIND_WORD[d.kind];
}
