// Recording a call, both sides: the call's sound (a shared browser tab, or the
// whole screen's sound on Windows, for desktop apps) mixed with the
// microphone, sent to HyPlug's server in short pieces cut at pauses (read by
// the speech model there, then deleted; see pieces.ts) and written in, in
// order, as each piece is read: the words follow the call a few seconds
// behind, and after End only the last piece is left to read.
import { useEffect, useRef, useState } from "react";

import { guardLeaving } from "../../leaveGuard";
import { useHoldPage, usePageKept } from "../keptPages";
import { MIC_BLOCKED, micProblem, whenMicAllowed } from "./micProblem";
import { loudness, PIECE_MAX_MS, type Recording, recordPieces } from "./pieces";
import { readText, recorderType, savedLanguage, uploadPiece } from "./useDictation";

export type CallRecordingState = "idle" | "starting" | "recording" | "finishing";

/** The longest piece sent to the server (most end sooner, at a pause). */
export const PART_MS = PIECE_MAX_MS;
/** The longest call recorded (a whole call is kept in at most 100,000 characters: fast talk is about 1,100 a minute). */
export const MAX_CALL_MS = 60 * 60 * 1000;
/** A piece waits behind others while the server is busy: wait longer than for one dictation. */
const GIVE_UP_MS = 15 * 60 * 1000;
/**
 * A piece still not read this long after a newer one is (its reading went
 * wrong, or is being tried again) is passed over: the newer words go in, and
 * its words go in when they come.
 */
export const LATE_MS = 20 * 1000;

export const NO_CALL_SOUND = "No call sound was shared. Start again and tick “Also share tab audio” (a call in a browser tab) "
  + "or “Share system audio” (the entire screen, on Windows). On a Mac, a desktop app’s sound cannot be shared: "
  + "open the call in the browser instead (Teams, Zoom or Google Meet on the web). Firefox cannot share a call’s sound: "
  + "use Chrome or Edge.";

/** Whether this browser can record a call: share another tab's or the screen's sound, and record it. */
export function canRecordCall(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof window.AudioContext === "function"
    && typeof navigator.mediaDevices === "object" && typeof navigator.mediaDevices.getDisplayMedia === "function";
}

/** The pieces of a call: how many started, which is next to write in, what each said. */
interface Parts {
  next: number; sent: number; texts: Map<number, string>; pending: number; ending: boolean; seconds: number;
  late: Set<number>; // passed over (LATE_MS): written in when they come
  behindSince: number | null; // since when a newer piece waits on the next one
}
const fresh = (): Parts => ({ next: 0, sent: 0, texts: new Map(), pending: 0, ending: false, seconds: 0, late: new Set(), behindSince: null });

const stopAll = (...streams: (MediaStream | null)[]) => {
  for (const s of streams) for (const t of s?.getTracks() ?? []) t.stop();
};

/**
 * onText gets each minute's words, in the call's order (true back: the call
 * is as long as it may be, end it); onDone the call's length in seconds once
 * the last minute is written in.
 */
export function useCallRecording(onText: (text: string) => boolean | undefined, onDone: (seconds: number) => void) {
  const [state, setState] = useState<CallRecordingState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [waiting, setWaiting] = useState(0); // pieces sent, not written in yet
  const [lost, setLost] = useState(0); // pieces the server could not read
  const handlers = useRef({ onText, onDone });
  useEffect(() => { handlers.current = { onText, onDone }; }, [onText, onDone]);
  const live = useRef<{
    display: MediaStream; mic: MediaStream; audio: AudioContext; mixed: MediaStream; recording: Recording; started: number;
  } | null>(null);
  const parts = useRef<Parts>(fresh());
  const lateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gone = useRef(false);
  const abandoned = useRef(false); // Stop waiting: the pieces still being read are given up

  // The pieces read so far, in order: one read early waits for the one
  // before it, for LATE_MS at most (then that one goes in when it comes).
  const flush = (): boolean => {
    const p = parts.current;
    let full = false;
    const write = (i: number) => {
      const text = (p.texts.get(i) ?? "").trim();
      p.texts.delete(i);
      if (text && !gone.current && handlers.current.onText(text)) full = true;
    };
    for (const i of [...p.late]) {
      if (p.texts.has(i)) { p.late.delete(i); write(i); }
    }
    for (;;) {
      if (p.texts.has(p.next)) { write(p.next); p.next += 1; p.behindSince = null; continue; }
      if (![...p.texts.keys()].some((i) => i > p.next)) break; // nothing newer is waiting on it
      p.behindSince ??= Date.now();
      const left = p.behindSince + LATE_MS - Date.now();
      if (left > 0) {
        if (lateTimer.current === null) {
          lateTimer.current = setTimeout(() => { lateTimer.current = null; if (flush() && live.current) end(); }, left);
        }
        break;
      }
      p.late.add(p.next);
      p.next += 1;
      p.behindSince = null;
    }
    // Done once every part started has been written in (the last one is
    // handed over a moment after End, when its recorder stops).
    if (p.ending && p.next === p.sent && p.late.size === 0 && !gone.current) {
      p.ending = false;
      setState("idle");
      handlers.current.onDone(p.seconds);
    }
    return full;
  };

  const end = () => {
    const l = live.current;
    if (!l) return;
    live.current = null;
    parts.current.ending = true;
    parts.current.seconds = Math.round((Date.now() - l.started) / 1000);
    setState("finishing");
    l.recording.stop(); // the last piece is sent
    stopAll(l.display, l.mic, l.mixed);
    void l.audio.close();
    flush(); // done now if every part is in already
  };

  const send = async (blob: Blob, index: number, language: ReturnType<typeof savedLanguage>) => {
    const p = parts.current;
    try {
      if (blob.size === 0) throw new Error("empty");
      const d = await uploadPiece(blob, language, () => gone.current || abandoned.current, GIVE_UP_MS);
      p.texts.set(index, (await readText(d.id, () => gone.current || abandoned.current, GIVE_UP_MS)) ?? "");
    } catch {
      p.texts.set(index, ""); // the rest of the call still comes in
      if (!gone.current && blob.size > 0) setLost((n) => n + 1);
    } finally {
      p.pending -= 1;
      if (!gone.current) setWaiting(p.pending);
      if (flush() && live.current) end(); // as long as a whole call may be
    }
  };

  // After End, while the last pieces are still being read (the speech reader
  // slow or down): give them up and sort what is in.
  const stopWaiting = () => {
    const p = parts.current;
    if (!p.ending) return;
    abandoned.current = true;
    let missed = 0;
    for (const i of [...p.late, ...Array.from({ length: Math.max(0, p.sent - p.next) }, (_, k) => p.next + k)]) {
      if (!p.texts.has(i)) { p.texts.set(i, ""); missed += 1; }
    }
    if (missed > 0) setLost((n) => n + missed);
    flush();
  };

  const start = async () => {
    if (state !== "idle") return;
    setError(null);
    setLost(0);
    setSeconds(0);
    abandoned.current = false;
    setState("starting");
    // Made now, within the click: a sound context made after the share picker
    // may stay suspended (no longer the person's gesture), recording silence.
    let audio: AudioContext;
    try {
      audio = new AudioContext();
    } catch {
      setState("idle");
      setError("Sound cannot be recorded on this computer (no sound device was found): type the call’s notes instead.");
      return;
    }
    void audio.resume();
    const fail = (why: string, ...streams: MediaStream[]) => {
      stopAll(...streams);
      void audio.close();
      setState("idle");
      setError(why);
    };
    let display: MediaStream;
    try {
      const share: DisplayMediaStreamOptions & { systemAudio: string; selfBrowserSurface: string } = {
        video: { frameRate: { ideal: 1, max: 5 } }, // needed to share; never recorded
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        // Chrome and Edge: offer the screen's sound, and other tabs before this one.
        systemAudio: "include", selfBrowserSurface: "exclude",
      };
      display = await navigator.mediaDevices.getDisplayMedia(share);
    } catch {
      fail("Nothing was shared: start again and pick the call (its tab, or the entire screen).");
      return;
    }
    if (display.getAudioTracks().length === 0) {
      fail(NO_CALL_SOUND, display);
      return;
    }
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      fail(micProblem(e), display);
      return;
    }
    if (gone.current) { stopAll(display, mic); void audio.close(); return; }
    // Both sides into one sound, never played back (no echo on the call).
    const out = audio.createMediaStreamDestination();
    audio.createMediaStreamSource(new MediaStream(display.getAudioTracks())).connect(out);
    audio.createMediaStreamSource(mic).connect(out);
    void audio.resume();
    // "Stop sharing" in the browser's bar ends the recording, as End does.
    for (const t of display.getTracks()) t.addEventListener("ended", () => { end(); });
    parts.current = fresh();
    const language = savedLanguage();
    const type = recorderType();
    const recording = recordPieces(out.stream, {
      type, bitsPerSecond: 32000, level: loudness(audio, out.stream),
      busy: () => parts.current.pending > 0, // the last piece not read yet: the next one grows
      onStart: () => { parts.current.sent += 1; }, // counted as it starts: End waits for it
      onPiece: (blob, index) => {
        if (gone.current || abandoned.current) return;
        parts.current.pending += 1;
        setWaiting(parts.current.pending);
        void send(blob, index, language);
      },
      onEnded: () => { if (live.current?.recording === recording) end(); }, // the mixed sound ended: as End
    });
    live.current = { display, mic, audio, mixed: out.stream, recording, started: Date.now() };
    setState("recording");
  };

  useEffect(() => {
    if (state !== "recording") return undefined;
    const started = live.current?.started ?? Date.now();
    const tick = setInterval(() => {
      const ms = Date.now() - started;
      setSeconds(Math.floor(ms / 1000));
      if (ms >= MAX_CALL_MS) end();
    }, 500);
    return () => { clearInterval(tick); };
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps -- end reads refs only

  useEffect(() => (error === MIC_BLOCKED ? whenMicAllowed(() => { setError(null); }) : undefined), [error]);

  // Going to another page of HyPlug keeps this one, hidden, the call going
  // on; leaving HyPlug (closing the browser tab) would lose the call, until
  // its last minute is written in: asked first. Outside HyPlug's pages
  // (nothing keeps it), leaving is asked too.
  const busy = state === "recording" || state === "finishing";
  const kept = usePageKept();
  useHoldPage(state === "recording" ? "A call is being recorded" : state === "finishing" ? "The call is being read" : null);
  useEffect(() => {
    if (!busy) return undefined;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    const unguard = kept ? () => {} : guardLeaving(() => window.confirm("A call is being recorded here. Leave and lose it?"));
    return () => { window.removeEventListener("beforeunload", ask); unguard(); };
  }, [busy, kept]);

  useEffect(() => {
    gone.current = false; // mounted (again: React's development mode mounts twice)
    return () => {
      gone.current = true; // closed meanwhile: nothing is put in, everything stops
      const l = live.current;
      live.current = null;
      if (!l) return;
      l.recording.stop();
      stopAll(l.display, l.mic, l.mixed);
      void l.audio.close();
    };
  }, []);
  useEffect(() => () => { if (lateTimer.current) clearTimeout(lateTimer.current); }, []);

  return { state, error, seconds, waiting, lost, start, end, stopWaiting, clearError: () => { setError(null); } };
}
