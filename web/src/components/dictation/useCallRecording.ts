// Recording a call, both sides: the call's sound (a browser tab shared in the
// share window, every time; or the whole screen's sound on Windows, for
// desktop apps; or the Call sound device, only when chosen for the call)
// mixed with the microphone, sent to HyPlug's server in short pieces cut at pauses (read by
// the speech model there, then deleted; see pieces.ts) and written in, in
// order, as each piece is read: the words follow the call a few seconds
// behind, and after End only the last piece is left to read. The call's
// sound can also come from the LinkedIn companion's shortcuts (a call's tab
// with no share window, or the screen's): see callShortcuts.ts.
// Each piece's recording is kept in the browser until its words are in: one
// not read for a passing reason (HyPlug restarting in an update, the speech
// reader busy) is sent again at End, and counts as lost only when the server
// says it can never be read, or it still is not after that.
import { useEffect, useRef, useState } from "react";

import { guardLeaving } from "../../leaveGuard";
import { useHoldPage, usePageHidden, usePageKept } from "../keptPages";
import { useTabHidden } from "../tabHidden";
import { CLICK_FIRST, type CallSource, ENDED_STARTING, registerRecorder, tellCallEnded, tellCallStarted } from "./callShortcuts";
import { useSilenceWatch } from "./callSilence";
import { CANNOT_MIX, noSoundShared, NOTHING_SHARED, SHARE_CALL, sharedSurface, shareStopped } from "./callShare";
import { callSoundMissing, openCallSound, savedCallSound } from "./callSound";
import { MIC_BLOCKED, micProblem, whenMicAllowed } from "./micProblem";
import { CALL_PIECES, loudness, type Recording, recordPieces } from "./pieces";
import { type AskNames, useNamesSaid } from "./callNames";
import { fresh, leftToRead, type Parts, stopAll } from "./callRecordingParts";
import { NotReadYet, readPiece, recorderType, savedLanguage } from "./useDictation";

export type CallRecordingState = "idle" | "starting" | "recording" | "finishing";

/** The longest piece sent to the server (most end sooner, at a pause). */
export const PART_MS = CALL_PIECES.max;
/** The longest call recorded (a whole call is kept in at most 100,000 characters: fast talk is about 1,100 a minute). */
export const MAX_CALL_MS = 60 * 60 * 1000;
/** A piece waits behind others while the server is busy: wait longer than for one dictation. */
const GIVE_UP_MS = 15 * 60 * 1000;
/**
 * A piece still not read this long after a newer one is (its reading went
 * wrong, or is being tried again) is passed over: the newer words go in, and
 * its words go in when they come. Longer than a second reading may take (a
 * piece the fast reader was unsure of waits up to a minute for Whisper, then
 * is read), so the call's words stay in their order.
 */
export const LATE_MS = 90 * 1000;

export const NO_SCREEN_SOUND = "No call sound was shared. Press the shortcut again and tick “Share system audio” in Chrome’s share window.";

/** Chrome's way to take the sound the companion handed over: a tab's, or the screen's (asked with its picture, never recorded). */
export function captureConstraints({ kind, streamId }: CallSource): MediaStreamConstraints {
  const from = { chromeMediaSource: kind === "tab" ? "tab" : "desktop", chromeMediaSourceId: streamId };
  return (kind === "tab"
    ? { audio: { mandatory: from } }
    : { audio: { mandatory: from }, video: { mandatory: { ...from, maxFrameRate: 1 } } }) as unknown as MediaStreamConstraints;
}

/** Whether this browser can record a call: share another tab's or the screen's sound, and record it. */
export function canRecordCall(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof window.AudioContext === "function"
    && typeof navigator.mediaDevices === "object" && typeof navigator.mediaDevices.getDisplayMedia === "function";
}

/**
 * onText gets each minute's words, in the call's order (true back: the call
 * is as long as it may be, end it); onDone the call's length in seconds, and
 * how many pieces could not be read, once the last minute is written in. shortcut: whether the companion's shortcut
 * may record here now (where Record call is offered), and what to do first. askNames: those that may be said on it.
 */
export function useCallRecording(onText: (text: string) => boolean | undefined, onDone: (seconds: number, lost: number) => void,
  shortcut?: { offered: boolean; before?: () => void }, askNames?: AskNames) {
  const [state, setState] = useState<CallRecordingState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [left, setLeft] = useState(0); // how much of the call is sent but not read yet, in seconds
  const [lost, setLost] = useState(0); // pieces the server could not read
  const handlers = useRef({ onText, onDone });
  useEffect(() => { handlers.current = { onText, onDone }; }, [onText, onDone]);
  const live = useRef<{
    display: MediaStream; mic: MediaStream; audio: AudioContext; mixed: MediaStream; recording: Recording; started: number;
    shortcut: boolean; // started by the companion's shortcut: it is told when the call ends
  } | null>(null);
  const parts = useRef<Parts>(fresh());
  const lateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gone = useRef(false);
  const starting = useRef(false); // asking for the call's sound and the microphone
  const stopAsked = useRef(false); // ended while starting
  const names = useNamesSaid(askNames);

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
      handlers.current.onDone(p.seconds, p.lost);
    }
    return full;
  };

  const end = () => {
    const l = live.current;
    if (!l) {
      if (starting.current) stopAsked.current = true; // it stops as soon as its sound is in hand
      return;
    }
    live.current = null;
    parts.current.ending = true;
    parts.current.seconds = Math.round((Date.now() - l.started) / 1000);
    setState("finishing");
    l.recording.stop(); // the last piece is sent
    stopAll(l.display, l.mic, l.mixed);
    void l.audio.close();
    if (l.shortcut) tellCallEnded();
    sendAgain(parts.current); // the pieces not read for a passing reason, once more
    flush(); // done now if every part is in already
  };

  /** Sends again (once) the pieces not read for a passing reason: at End, or as they fail after it. */
  const sendAgain = (p: Parts) => {
    for (const [index, { blob, language, kept }] of [...p.again]) {
      p.again.delete(index);
      p.pending += 1;
      void send(blob, index, language, { kept });
    }
  };

  // again: this is the piece sent again (not kept for another try after it).
  const send = async (blob: Blob, index: number, language: ReturnType<typeof savedLanguage>, again?: { kept: string | null }) => {
    const p = parts.current; // this recording's: a piece given up (Stop waiting) never counts in the next one
    const givenUp = () => gone.current || p.abandoned;
    const shown = () => !gone.current && p === parts.current && !p.abandoned;
    try {
      if (blob.size === 0) throw new Error("empty");
      p.texts.set(index, (await readPiece(blob, language, givenUp, GIVE_UP_MS, { kept: again?.kept ?? null, names: names.now() })) ?? "");
      p.unread.delete(index);
    } catch (e) {
      if (e instanceof NotReadYet && !again && !givenUp()) {
        p.again.set(index, { blob, language, kept: e.id }); // its recording kept: sent again at End
        if (p.ending) sendAgain(p); // End pressed already: at once
      } else {
        p.texts.set(index, ""); // the rest of the call still comes in
        p.unread.delete(index);
        if (shown() && blob.size > 0) { p.lost += 1; setLost(p.lost); }
      }
    } finally {
      p.pending -= 1;
      if (shown()) setLeft(leftToRead(p));
      if (p === parts.current && flush() && live.current) end(); // as long as a whole call may be
    }
  };

  // After End, while the last pieces are still being read (the speech reader
  // slow or down): give them up and keep what is in.
  const stopWaiting = () => {
    const p = parts.current;
    if (!p.ending) return;
    p.abandoned = true;
    p.again.clear(); // not sent again: counted below
    p.unread.clear();
    setLeft(0);
    let missed = 0;
    for (const i of [...p.late, ...Array.from({ length: Math.max(0, p.sent - p.next) }, (_, k) => p.next + k)]) {
      if (!p.texts.has(i)) { p.texts.set(i, ""); missed += 1; }
    }
    p.lost += missed;
    setLost(p.lost);
    flush();
  };

  // Record call (source null: the share window, within the click; withCallSound: the Call sound device
  // instead, chosen for this call), or the sound a shortcut handed over. The reason it did not start, or null.
  const begin = async (source: CallSource | null, withCallSound = false): Promise<string | null> => {
    if (state !== "idle" || starting.current) return "A call is being recorded already.";
    [starting.current, stopAsked.current] = [true, false];
    return opening(source, withCallSound).finally(() => { starting.current = false; });
  };
  const askedToStop = () => stopAsked.current || gone.current; // read afresh after each wait (gone: the page closed)
  const opening = async (source: CallSource | null, withCallSound: boolean): Promise<string | null> => {
    setError(null);
    setLost(0);
    setSeconds(0);
    setLeft(0);
    setState("starting");
    // Made now, within the click: a sound context made after the share picker
    // may stay suspended (no longer the person's gesture), recording silence.
    let audio: AudioContext;
    try {
      audio = new AudioContext();
    } catch {
      const why = "Sound cannot be recorded on this computer (no sound device was found): type the call’s notes instead.";
      setState("idle");
      setError(why);
      return why;
    }
    void audio.resume();
    const fail = (why: string, ...streams: MediaStream[]) => {
      stopAll(...streams);
      void audio.close();
      setState("idle");
      setError(why);
      return why;
    };
    // Ended (the shortcut pressed again) while it was starting, or the page closed: nothing is recorded.
    const ended = (...streams: MediaStream[]) => {
      stopAll(...streams);
      void audio.close();
      if (gone.current) return "Closed.";
      setState("idle");
      return ENDED_STARTING;
    };
    let display: MediaStream;
    let missing = ""; // the call sound device chosen here, not found: said once recording
    let device: string | null = null; // the call sound device recorded from, by name
    if (source) {
      // Without a click on this page first, Chrome keeps its sound off: the call would be recorded silent.
      await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 1000))]);
      if (audio.state !== "running") return fail(CLICK_FIRST);
      if (!source.audio) return fail(NO_SCREEN_SOUND);
      try {
        display = await navigator.mediaDevices.getUserMedia(captureConstraints(source));
      } catch {
        return fail("The call’s sound could not be taken: press the shortcut again.");
      }
    } else {
      // Record call: the share window, every time (callShare.ts). The Call sound device (callSound.ts) only when
      // chosen for this call ("or with …" beside Record call), never in its place without a word.
      const opened: Awaited<ReturnType<typeof openCallSound>> = withCallSound ? await openCallSound() : {};
      if (opened.missing) missing = opened.missing;
      if (opened.stream) {
        display = opened.stream;
        device = savedCallSound()?.label || "the Call sound device";
      } else try {
        display = await navigator.mediaDevices.getDisplayMedia(SHARE_CALL);
      } catch {
        return fail(missing ? callSoundMissing(missing) : NOTHING_SHARED);
      }
    }
    if (askedToStop()) return ended(display);
    const surface = source !== null || device !== null ? undefined : sharedSurface(display); // what the share window shared
    // Shared without its sound (its box not ticked): said at once, nothing recorded (never only the recruiter's side).
    if (display.getAudioTracks().length === 0) return fail(source ? NO_SCREEN_SOUND : noSoundShared(surface), display);
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      return fail(micProblem(e), display);
    }
    // Stop sharing pressed meanwhile: nothing is recorded (never the microphone alone).
    if (askedToStop() || shareStopped(display)) return ended(display, mic);
    // Both sides into one sound; the microphone never played back (no echo on the call).
    let out: MediaStreamAudioDestinationNode;
    try {
      out = audio.createMediaStreamDestination();
      const call = audio.createMediaStreamSource(new MediaStream(display.getAudioTracks()));
      call.connect(out);
      // A tab the companion hears goes silent for the recruiter: its sound is played here instead.
      if (source?.kind === "tab") call.connect(audio.destination);
      audio.createMediaStreamSource(mic).connect(out);
    } catch {
      return fail(CANNOT_MIX, display, mic); // never left "Starting…", the share and the microphone on
    }
    void audio.resume();
    // "Stop sharing" in the browser's bar ends the recording, as End does.
    for (const t of display.getTracks()) t.addEventListener("ended", () => { end(); });
    parts.current = fresh(); // a recording after another starts afresh: the last one's pieces never count in it
    if (lateTimer.current) { clearTimeout(lateTimer.current); lateTimer.current = null; }
    const language = savedLanguage();
    const type = recorderType();
    const recording = recordPieces(out.stream, {
      type, bitsPerSecond: 32000, level: loudness(audio, out.stream), lengths: CALL_PIECES,
      busy: () => parts.current.pending > 0, // the last piece not read yet: the next one grows
      onStart: () => { parts.current.sent += 1; names.ask(); }, // counted as it starts: End waits for it
      onPiece: (blob, index, ms) => {
        if (gone.current || parts.current.abandoned) return;
        parts.current.pending += 1;
        parts.current.unread.set(index, ms);
        setLeft(leftToRead(parts.current));
        void send(blob, index, language);
      },
      onEnded: () => { if (live.current?.recording === recording) end(); }, // the mixed sound ended: as End
    });
    live.current = { display, mic, audio, mixed: out.stream, recording, started: Date.now(), shortcut: source !== null };
    listenForSilence(audio, display, mic, device);
    setState("recording");
    if (source) tellCallStarted();
    if (missing) setError(callSoundMissing(missing));
    return null;
  };
  /** Record call: the share window; withCallSound: the Call sound device chosen on this computer instead. */
  const start = async (withCallSound = false) => { await begin(null, withCallSound); };

  // Said while recording when the call's side stays silent as the recruiter talks (callSilence.ts).
  const listenForSilence = useSilenceWatch(setError, () => live.current !== null && !gone.current);

  // The companion's shortcuts record into this call screen while it is in front and offers Record call.
  const pageHidden = usePageHidden();
  const tabHidden = useTabHidden();
  const hidden = pageHidden || tabHidden; // kept behind another page, or in a section tab not shown
  const now = useRef({ hidden, shortcut, state, begin, end });
  useEffect(() => { now.current = { hidden, shortcut, state, begin, end }; });
  useEffect(() => registerRecorder({
    visible: () => !now.current.hidden,
    offered: () => now.current.shortcut?.offered === true,
    state: () => now.current.state,
    start: (source) => { now.current.shortcut?.before?.(); return now.current.begin(source); },
    end: () => { now.current.end(); },
  }), []);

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
      if (l.shortcut) tellCallEnded();
    };
  }, []);
  useEffect(() => () => { if (lateTimer.current) clearTimeout(lateTimer.current); }, []);

  return { state, error, seconds, left, lost, start, end, stopWaiting, clearError: () => { setError(null); } };
}
