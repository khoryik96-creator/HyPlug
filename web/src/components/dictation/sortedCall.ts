// A call's words (or spoken or typed notes) sorted into the call's sections by
// the company's AI: asked for, waited for (what it has written so far told
// meanwhile), and how the sorted text goes into a box.
import { api, type Schemas, unwrap } from "../../api/client";
import { askUntil, START_MS, throughTrouble } from "./askAgain";

export type CallSection = Schemas["DictationSection"];
export type SortedCall = { sections: Schemas["DictationSortedText"][]; other: string; rough?: boolean };
export type NotesKind = Schemas["DictationNotesKind"];

const ASK_EVERY_MS = 1000;
const GIVE_UP_MS: Record<NotesKind, number> = { notes: 2 * 60 * 1000, call: 6 * 60 * 1000, note: 6 * 60 * 1000 }; // a long call takes the AI minutes

/**
 * Adds text to a box's text, on a new line when it has some. What was typed
 * is left exactly as it is (a space just typed is kept), so a person typing
 * in the box while a sort lands goes on where they were.
 */
export function addTo(current: string | undefined, text: string): string {
  const now = current ?? "";
  if (!now.trim()) return text;
  return now.endsWith("\n") ? now + text : `${now}\n${text}`;
}

/**
 * Has the AI sort text into sections, and waits for it; null once nobody
 * waits any more. soFar: told what it has written until then, about once a
 * second, for the page to show meanwhile. It is not checked as a whole yet,
 * and may still change: only the result is to be kept.
 */
export async function sortedCall(
  text: string, sections: CallSection[], kind: NotesKind, gone: () => boolean, soFar?: (s: SortedCall) => void,
): Promise<SortedCall | null> {
  const started = await throughTrouble(async () => unwrap(await api.POST("/v1/dictations/sorts", { body: { text, sections, kind } })), gone, START_MS);
  const ask = async () => unwrap(await api.GET("/v1/dictations/sorts/{sortId}", { params: { path: { sortId: started.id } } }));
  const sorted = await askUntil(ask, (s) => {
    if (s.status === "failed") throw new Error(s.error ?? "The notes could not be sorted: they stay as spoken.");
    const written = { sections: s.sections, other: s.other ?? "" };
    if (s.status === "done") return { ...written, rough: s.rough === true };
    if (written.sections.length > 0 || written.other) soFar?.(written);
    return undefined;
  }, { every: ASK_EVERY_MS, giveUpMs: GIVE_UP_MS[kind], gone });
  if (sorted === "gone") return null;
  if (sorted !== "late") return sorted.got;
  throw new Error(kind === "call"
    ? "The AI is not answering: the full call is below; sort it again, or fill the boxes from it."
    : "The AI is not answering: the notes stay here, and are saved with the other notes.");
}
