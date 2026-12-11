// Editing waits while the AI fills a record in (1.176.1: a CV being read into
// a profile, a new company's industry being picked), unless the person edits
// anyway (1.176.2): a reading waiting long for the reader, or stuck, never
// locks a record.
import { useState } from "react";

/** Whether editing waits now (busy: the AI is filling it in), and a way to edit anyway; a new filling-in waits again. */
export function useAiFilling(busy: boolean): { locked: boolean; editAnyway: () => void } {
  const [anyway, setAnyway] = useState(false);
  const [was, setWas] = useState(busy);
  if (busy !== was) {
    setWas(busy);
    if (!busy) setAnyway(false);
  }
  return { locked: busy && !anyway, editAnyway: () => { setAnyway(true); } };
}

/** What the AI is doing, that the page updates by itself, and Edit anyway. */
export function AiFillingNote({ doing, onEditAnyway }: { doing: string; onEditAnyway: () => void }) {
  return (
    <p className="panel ai-filling" role="status">
      {doing} You can edit it as soon as it is done: the page updates by itself.{" "}
      <button type="button" className="link" onClick={onEditAnyway}>Edit anyway</button>
    </p>
  );
}
