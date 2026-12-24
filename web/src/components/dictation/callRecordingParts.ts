// A recorded call's pieces as useCallRecording.ts follows them: how many
// started, which is next to write in, what each said, and those kept in the
// browser to send again (not read for a passing reason).
import type { DictationLanguage } from "./useDictation";

/** The pieces of a call: how many started, which is next to write in, what each said. */
export interface Parts {
  next: number; sent: number; texts: Map<number, string>; pending: number; ending: boolean; seconds: number;
  late: Set<number>; // passed over (LATE_MS): written in when they come
  again: Map<number, Again>; // not read for a passing reason: sent again at End (their recordings kept until then)
  unread: Map<number, number>; // how long (ms) each piece not read yet is, those to send again too
  behindSince: number | null; // since when a newer piece waits on the next one
  lost: number; // could not be read into words, or given up with Stop waiting: told at the end
  abandoned: boolean; // Stop waiting: the pieces still being read are given up (this recording's only: the next one starts afresh)
}
/** A piece to send again: its recording, its language, and the id of the copy the server kept (null: none). */
export type Again = { blob: Blob; language: DictationLanguage; kept: string | null };
export const fresh = (): Parts => ({ next: 0, sent: 0, texts: new Map(), pending: 0, ending: false, seconds: 0, late: new Set(), again: new Map(),
  unread: new Map(), behindSince: null, lost: 0, abandoned: false });

/** What a saved call says of the pieces that could not be read ("": none). */
export const partsLost = (n: number) => (n > 0 ? `${String(n)} ${n === 1 ? "part" : "parts"} of the recording could not be written down.` : "");

/** How much of the call is not read yet, in seconds. */
export const leftToRead = (p: Parts) => Math.round([...p.unread.values()].reduce((sum, ms) => sum + ms, 0) / 1000);

export const stopAll = (...streams: (MediaStream | null)[]) => {
  for (const s of streams) for (const t of s?.getTracks() ?? []) t.stop();
};

