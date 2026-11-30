// Recording a call, both sides: the call's sound (a shared browser tab, or the
// whole screen's sound on Windows, for desktop apps) mixed with the
// microphone, sent to the server a minute at a time (read by the speech model
// there, then deleted) and written in, in order, as each minute is read.
import { useEffect, useRef, useState } from "react";

import { uploadDictation } from "../../api/files";
import { guardLeaving } from "../../leaveGuard";
import { useHoldPage, usePageKept } from "../keptPages";
import { MIC_BLOCKED, micProblem, whenMicAllowed } from "./micProblem";
import { readText, recorderType, savedLanguage } from "./useDictation";

export type CallRecordingState = "idle" | "starting" | "recording" | "finishing";

/** How long each part sent to the server is (the server reads at most ten minutes at once). */
export const PART_MS = 60 * 1000;
/** The longest call recorded (a whole call is kept in at most 100,000 characters: fast talk is about 1,100 a minute). */
export const MAX_CALL_MS = 60 * 60 * 1000;
/** A minute waits behind others while the server is busy: wait longer than for one dictation. */
const GIVE_UP_MS = 15 * 60 * 1000;

export const NO_CALL_SOUND = "No call sound was shared. Start again and tick “Also share tab audio” (a call in a browser tab) "
  + "or “Share system audio” (the entire screen, on Windows). On a Mac, a desktop app’s sound cannot be shared: "
  + "open the call in the browser instead (Teams, Zoom or Google Meet on the web). Firefox cannot share a call’s sound: "
  + "use Chrome or Edge.";

/** Whether this browser can record a call: share another tab's or the screen's sound, and record it. */
export function canRecordCall(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof window.AudioContext === "function"
    && typeof navigator.mediaDevices === "object" && typeof navigator.mediaDevices.getDisplayMedia === "function";
}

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
  const [waiting, setWaiting] = useState(0); // minutes sent, not written in yet
  const [lost, setLost] = useState(0); // minutes the server could not read
  const handlers = useRef({ onText, onDone });
  useEffect(() => { handlers.current = { onText, onDone }; }, [onText, onDone]);
  const live = useRef<{
    display: MediaStream; mic: MediaStream; audio: AudioContext; mixed: MediaStream;
    recorder: MediaRecorder | null; timer: ReturnType<typeof setTimeout> | null; started: number;
  } | null>(null);
  const parts = useRef<{ next: number; sent: number; texts: Map<number, string>; pending: number; ending: boolean; seconds: number }>(
    { next: 0, sent: 0, texts: new Map(), pending: 0, ending: false, seconds: 0 });
  const gone = useRef(false);
  const abandoned = useRef(false); // Stop waiting: the minutes still being read are given up

  // The minutes read so far, in order: one read early waits for the one before it.
  const flush = () => {
    const p = parts.current;
    let full = false;
    while (p.texts.has(p.next)) {
      const text = p.texts.get(p.next) ?? "";
      p.texts.delete(p.next);
      p.next += 1;
      if (text.trim() && !gone.current && handlers.current.onText(text.trim())) full = true;
    }
    // Done once every part started has been written in (the last one is
    // handed over a moment after End, when its recorder stops).
    if (p.ending && p.next === p.sent && !gone.current) {
      p.ending = false;
      setState("idle");
      handlers.current.onDone(p.seconds);
    }
    return full;
  };

  // Records the next part on the same mixed sound; the old part stops just
  // after the new one starts, so no word falls between them.
  const nextPart = (language: ReturnType<typeof savedLanguage>) => {
    const l = live.current;
    if (!l) return;
    const type = recorderType();
    const r = new MediaRecorder(l.mixed, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000 });
    const chunks: Blob[] = [];
    const index = parts.current.sent;
    parts.current.sent += 1;
    r.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    r.onstop = () => {
      if (gone.current || abandoned.current) return;
      parts.current.pending += 1;
      setWaiting(parts.current.pending);
      void send(new Blob(chunks, { type: r.mimeType || type || "audio/webm" }), index, language);
    };
    const before = l.recorder;
    l.recorder = r;
    r.start();
    if (before && before.state !== "inactive") before.stop();
    l.timer = setTimeout(() => { nextPart(language); }, PART_MS);
  };

  const end = () => {
    const l = live.current;
    if (!l) return;
    live.current = null;
    if (l.timer) clearTimeout(l.timer);
    parts.current.ending = true;
    parts.current.seconds = Math.round((Date.now() - l.started) / 1000);
    setState("finishing");
    if (l.recorder && l.recorder.state !== "inactive") l.recorder.stop(); // the last part is sent
    stopAll(l.display, l.mic, l.mixed);
    void l.audio.close();
    flush(); // done now if every part is in already
  };

  const send = async (blob: Blob, index: number, language: ReturnType<typeof savedLanguage>) => {
    const p = parts.current;
    try {
      if (blob.size === 0) throw new Error("empty");
      const d = await uploadDictation(blob, language);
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

  // After End, while the last minutes are still being read (the speech reader
  // slow or down): give them up and sort what is in.
  const stopWaiting = () => {
    const p = parts.current;
    if (!p.ending) return;
    abandoned.current = true;
    let missed = 0;
    for (let i = p.next; i < p.sent; i += 1) {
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
    parts.current = { next: 0, sent: 0, texts: new Map(), pending: 0, ending: false, seconds: 0 };
    live.current = { display, mic, audio, mixed: out.stream, recorder: null, timer: null, started: Date.now() };
    nextPart(savedLanguage());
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
      if (l.timer) clearTimeout(l.timer);
      if (l.recorder && l.recorder.state !== "inactive") l.recorder.stop();
      stopAll(l.display, l.mic, l.mixed);
      void l.audio.close();
    };
  }, []);

  return { state, error, seconds, waiting, lost, start, end, stopWaiting, clearError: () => { setError(null); } };
}
