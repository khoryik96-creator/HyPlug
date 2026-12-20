import { type DragEvent as ReactDragEvent, useEffect, useRef, useState } from "react";

import { type About, AI_OFF_NOTE, askFor, type DropAsk, type Dropped, droppedRecord, KIND_WORD, MANY_NOTE, mayDrop, NOT_RECORD_NOTE } from "./bolaDrop";

/** What a drop target takes: a record to ask about, or a note on why it was refused. */
export type DropTake = { onRecord: (rec: Dropped) => void; onRefused: (note: string) => void };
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
 */
export function useBolaDrop({ onRecord, onRefused }: DropTake): { over: boolean; props: DropProps } {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const reset = () => { depth.current = 0; setOver(false); };
    document.addEventListener("dragend", reset);
    document.addEventListener("drop", reset);
    return () => { document.removeEventListener("dragend", reset); document.removeEventListener("drop", reset); };
  }, []);
  const props: DropProps = {
    onDragEnter: (e) => {
      if (!mayDrop(e.dataTransfer.types)) return;
      e.preventDefault();
      depth.current += 1;
      setOver(true);
    },
    onDragOver: (e) => {
      if (!mayDrop(e.dataTransfer.types)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: (e) => {
      if (!mayDrop(e.dataTransfer.types)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop: (e) => {
      if (!mayDrop(e.dataTransfer.types)) return; // text dragged into the box: typed in as usual
      e.preventDefault();
      depth.current = 0;
      setOver(false);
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

// The "Dropped:" chips, by answer id: kept in this browser tab only, never sent.
const chips = new Map<string, string>();

/**
 * Asks the chat's question about a record dropped (1.225.0), once per drop
 * (a nonce, so StrictMode's second run asks nothing), as soon as the AI's
 * state is known and the chat is not busy. With the AI off nothing is sent.
 */
export function useDroppedAsk(dropped: DropAsk | null | undefined, { known, enabled, busy, ask }: {
  known: boolean; enabled: boolean; busy: boolean;
  ask: (q: { question: string; about: About }, asked: (answerId: string) => void) => void;
}): { note: string | null; chip: (answerId: string) => string | undefined } {
  const handled = useRef(0);
  const [, setChipped] = useState(0);
  const rec = dropped && "rec" in dropped ? dropped.rec : null;
  const nonce = dropped?.nonce ?? 0;
  useEffect(() => {
    if (!rec || handled.current === nonce || !known || busy) return;
    handled.current = nonce;
    if (!enabled) return;
    ask(askFor(rec), (id) => { chips.set(id, rec.label ?? KIND_WORD[rec.kind]); setChipped((n) => n + 1); });
  }, [rec, nonce, known, enabled, busy, ask]);
  const note = !dropped ? null : "note" in dropped ? dropped.note : known && !enabled ? AI_OFF_NOTE : null;
  return { note, chip: (id) => chips.get(id) };
}
