// Keeps a call page's draft as it is typed (callDraft.ts), so a reload of the
// page does not lose it (1.145.0).
import { useCallback, useContext, useEffect, useRef } from "react";

import { clearCallDraft, writeCallDraft } from "./callDraft";
import { PageContext, whenDropped } from "./keptPages";

/**
 * Writes build()'s draft (null: nothing in it) after each render it changed in;
 * built in an effect, after the call notes told what of a recorded call waits
 * to be sorted. The function returned removes it once the call is saved: it is
 * not written again until the form is emptied (the saved form going away);
 * so does closing its record's tab to lose the work.
 */
export function useCallDraft(page: string, subjectId: string, build: () => object | null): () => void {
  const written = useRef<string | undefined>(undefined);
  const done = useRef(false);
  useEffect(() => {
    const draft = build();
    if (draft === null) done.current = false;
    if (done.current) return;
    const json = draft === null ? "" : JSON.stringify(draft);
    if (json === written.current) return;
    written.current = json;
    writeCallDraft(page, subjectId, draft);
  });
  const forget = useCallback(() => {
    done.current = true;
    written.current = "";
    clearCallDraft(page, subjectId);
  }, [page, subjectId]);
  // Its tab closed and the work chosen to be lost ("Close and lose it?"): the draft goes with it.
  const at = useContext(PageContext)?.key;
  useEffect(() => (at === undefined ? undefined : whenDropped(at, forget)), [at, forget]);
  return forget;
}
