// A recorded call's words between the call notes, the kept call and the
// boxes: what is added where, and what of them a save would leave out.
import type { CallWaits, KeptCall } from "./RecordCall";

/** A call's next minute, after the words before it. */
export const addSpoken = (current: string, text: string) => (current.trim() ? `${current.trim()} ${text}` : text);
/** The text with part (its first time) taken out. */
export const without = (text: string, part: string) => {
  const at = text.indexOf(part);
  return at < 0 ? text : (text.slice(0, at) + text.slice(at + part.length)).trim();
};

/** Between one recording's words and the next's, in the kept call and in those that wait for Sort. */
const NEXT = "\n\n";
/** Each recording's words that wait in the call notes. */
export const recordingsOf = (w: CallWaits | null) => w?.words.split(NEXT) ?? [];
/** A recording's words wait after those of the ones before it still waiting. */
export const waitsAfter = (before: CallWaits | null, seconds: number, whole: string): CallWaits =>
  (before ? { seconds: before.seconds + seconds, words: before.words + NEXT + whole } : { seconds, words: whole });

const withLost = (call: KeptCall, lost: number): KeptCall => (lost > 0 ? { ...call, lost: (call.lost ?? 0) + lost } : call);
/** A recording after another, in the kept call: after the last one's words (whole "": nothing was heard, or written). */
export const keptAfter = (before: KeptCall | null, whole: string, seconds: number, keep: boolean, lost: number): KeptCall =>
  withLost(before ? { ...before, ...(whole ? { text: before.text + NEXT + whole, seconds: before.seconds + seconds } : {}) } : { text: whole, seconds, keep }, lost);

/** A recorded call neither sorted (not all of it) nor kept: what saving does then. */
export const LEFT_OUT = "Saved as it is, the recorded call is left out: only what is in the boxes is kept.";
/** The same, with nothing in the boxes: there is nothing to save. */
export const NOTHING_YET = "Nothing to save yet: sort the call again, or fill the boxes from the full call.";
/** Whether a save now would leave out words of the recorded call. */
export const leavesOut = (call: KeptCall | null | undefined) => Boolean(call?.unsorted) && !call?.keep;
