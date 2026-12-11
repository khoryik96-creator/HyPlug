// The other side of a call recorded silent (1.173.2): a Call sound device
// that carries nothing (Stereo Mix with earphones in, or the call app's
// speaker not set to CABLE Input), or a tab or screen shared without its
// sound. The recording goes on with only the recruiter's side, so it is said
// as soon as they have talked a while and the call's side has stayed silent.
import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";

import { loudness } from "./pieces";

/** Quieter than this the whole time, the call's side carries nothing (digital silence, or a hiss). */
export const SILENT_LEVEL = 0.003;
/** The recruiter's microphone above this is someone talking. */
export const TALKING_LEVEL = 0.02;
/** Looked at for this long first (a call's other side may not have spoken yet). */
export const SILENCE_AFTER_MS = 12_000;
/** And the recruiter talked in at least this many looks (half a second each). */
const TALKED_LOOKS = 4;

export type Listened = { callLoudest: number; talkedLooks: number; elapsedMs: number };

/** Whether the call's side has been silent while the recruiter talked. Pure: unit tested. */
export function callSideSilent(l: Listened): boolean {
  return l.elapsedMs >= SILENCE_AFTER_MS && l.talkedLooks >= TALKED_LOOKS && l.callLoudest < SILENT_LEVEL;
}

/** What to do about it, by where the call's sound came from. */
export function silentCallSide(device: string | null): string {
  return device
    ? `Only your side is being recorded: no sound is coming from ${device}. With earphones in, set the call app’s speaker `
      + "to CABLE Input (VB-Audio Cable), or clear Call sound to share the call’s tab or screen instead."
    : "Only your side is being recorded: the shared tab or screen has no sound. End, then share again and tick "
      + "“Also share tab audio” (a tab) or “Share system audio” (the entire screen).";
}

/**
 * listen(...) watches a call just started: its side and the microphone,
 * every half second while recording (recording() false: stops). When the
 * call's side is silent as the recruiter talks, the error says so; once the
 * call's side is heard, that error is taken back.
 */
export function useSilenceWatch(setError: Dispatch<SetStateAction<string | null>>, recording: () => boolean) {
  const said = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  return (audio: AudioContext, display: MediaStream, mic: MediaStream, device: string | null) => {
    const call = loudness(audio, new MediaStream(display.getAudioTracks()));
    const me = loudness(audio, mic);
    stop();
    said.current = null;
    if (!call || !me) return;
    const heard = { callLoudest: 0, talkedLooks: 0, startedAt: Date.now() };
    timer.current = setInterval(() => {
      if (!recording()) { stop(); return; }
      heard.callLoudest = Math.max(heard.callLoudest, call());
      if (me() > TALKING_LEVEL) heard.talkedLooks += 1;
      const silent = callSideSilent({ ...heard, elapsedMs: Date.now() - heard.startedAt });
      if (silent && said.current === null) {
        said.current = silentCallSide(device);
        setError(said.current);
      } else if (!silent && said.current !== null) {
        const was = said.current;
        said.current = null;
        setError((e) => (e === was ? null : e)); // the other side is heard now
      }
    }, 500);
  };
}
