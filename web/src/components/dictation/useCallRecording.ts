// Recording a call, both sides: the call's sound (a shared browser tab, or the
// whole screen's sound on Windows, for desktop apps) mixed with the
// microphone, sent to the server a minute at a time (read by the speech model
// there, then deleted) and written in, in order, as each minute is read.
import { useEffect, useRef, useState } from "react";

import { uploadDictation } from "../../api/files";
import { readText, recorderType, savedLanguage } from "./useDictation";

export type CallRecordingState = "idle" | "starting" | "recording" | "finishing";

/** How long each part sent to the server is (the server reads at most ten minutes at once). */
export const PART_MS = 60 * 1000;
/** The longest call recorded: a whole call is kept in at most 100,000 characters. */
export const MAX_CALL_MS = 90 * 60 * 1000;
/** A minute waits behind others while the server is busy: wait longer than for one dictation. */
const GIVE_UP_MS = 15 * 60 * 1000;

export const NO_CALL_SOUND = "No call sound was shared. Start again and tick “Also share tab audio” (a call in a browser tab) "
  + "or “Share system audio” (the entire screen, on Windows). On a Mac, a desktop app’s sound cannot be shared: "
  + "open the call in the browser instead (Teams, Zoom or Google Meet on the web).";

/** Whether this browser can record a call: share another tab's or the screen's sound, and record it. */
export function canRecordCall(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof window.AudioContext === "function"
    && typeof navigator.mediaDevices === "object" && typeof navigator.mediaDevices.getDisplayMedia === "function";
}

const stopAll = (...streams: (MediaStream | null)[]) => {
  for (const s of streams) for (const t of s?.getTracks() ?? []) t.stop();
};

/**
 * onText gets each minute's words, in the call's order; onDone the call's
 * length in seconds once the last minute is written in.
 */
export function useCallRecording(onText: (text: string) => void, onDone: (seconds: number) => void) {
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

  // The minutes read so far, in order: one read early waits for the one before it.
  const flush = () => {
    const p = parts.current;
    while (p.texts.has(p.next)) {
      const text = p.texts.get(p.next) ?? "";
      p.texts.delete(p.next);
      p.next += 1;
      if (text.trim() && !gone.current) handlers.current.onText(text.trim());
    }
    // Done once every part started has been written in (the last one is
    // handed over a moment after End, when its recorder stops).
    if (p.ending && p.next === p.sent && !gone.current) {
      p.ending = false;
      setState("idle");
      handlers.current.onDone(p.seconds);
    }
  };

  const send = async (blob: Blob, index: number, language: ReturnType<typeof savedLanguage>) => {
    const p = parts.current;
    try {
      if (blob.size === 0) throw new Error("empty");
      const d = await uploadDictation(blob, language);
      p.texts.set(index, (await readText(d.id, () => gone.current, GIVE_UP_MS)) ?? "");
    } catch {
      p.texts.set(index, ""); // the rest of the call still comes in
      if (!gone.current && blob.size > 0) setLost((n) => n + 1);
    } finally {
      p.pending -= 1;
      if (!gone.current) setWaiting(p.pending);
      flush();
    }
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
      if (gone.current) return;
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

  const start = async () => {
    if (state !== "idle") return;
    setError(null);
    setLost(0);
    setSeconds(0);
    setState("starting");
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
      setState("idle");
      setError("Nothing was shared: start again and pick the call (its tab, or the entire screen).");
      return;
    }
    if (display.getAudioTracks().length === 0) {
      stopAll(display);
      setState("idle");
      setError(NO_CALL_SOUND);
      return;
    }
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      stopAll(display);
      setState("idle");
      setError("The microphone is not allowed: allow it for this site in the browser, then try again.");
      return;
    }
    if (gone.current) { stopAll(display, mic); return; }
    // Both sides into one sound, never played back (no echo on the call).
    const audio = new AudioContext();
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
    // Leaving the page would lose the call: the browser asks first.
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    return () => { clearInterval(tick); window.removeEventListener("beforeunload", ask); };
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps -- end reads refs only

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

  return { state, error, seconds, waiting, lost, start, end, clearError: () => { setError(null); } };
}
