// Speaking instead of typing: records from the microphone in short pieces
// cut at pauses (pieces.ts), sends each to HyPlug's server as it ends (read
// by the speech model there, then deleted), and hands back the words as each
// is read, in order, while the person still speaks; once stopped, only the
// last piece is left to read. One recording at a time, at most ten minutes.
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { uploadDictation } from "../../api/files";
import { useHoldPage } from "../keptPages";
import { MIC_BLOCKED, micProblem, whenMicAllowed } from "./micProblem";
import { loudness, type Recording, recordPieces } from "./pieces";

export type DictationLanguage = Schemas["DictationLanguage"];
export type DictationState = "idle" | "starting" | "recording" | "reading";

const MAX_MS = 10 * 60 * 1000; // the server reads at most ten minutes at once
const ASK_EVERY_MS = 400; // a piece is read in a few seconds: its words show at most this long after
const GIVE_UP_MS = 3 * 60 * 1000; // a recording takes seconds to read: the worker is likely down
/** Every piece of a recording was silent. */
export const NOTHING_HEARD_MIC = "Nothing was heard: check the microphone and speak again.";
/** Why a page is held while words are said into the mic on it, then read (keptPages). */
export const WORDS_SPOKEN = "Your words are being recorded";
export const WORDS_READ = "Your words are being read";
const LANGUAGE_KEY = "hyplug.dictation.language";
export const LANGUAGES: { code: DictationLanguage; short: string; name: string }[] = [
  { code: "en", short: "EN", name: "English" },
  { code: "ms", short: "BM", name: "Malay" },
  { code: "zh", short: "中", name: "Chinese" },
];

/** The language last chosen (English at first), kept in this browser. */
export function savedLanguage(): DictationLanguage {
  try {
    const v = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.some((l) => l.code === v) ? v as DictationLanguage : "en";
  } catch { return "en"; }
}

export function saveLanguage(l: DictationLanguage) {
  try { localStorage.setItem(LANGUAGE_KEY, l); } catch { /* private window: this time only */ }
}

/** Whether this browser can record (a secure page with a microphone API). */
export function canRecord(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof navigator.mediaDevices === "object";
}

/** The recording format: WebM with Opus where the browser has it (Chrome, Edge, Firefox), else its own (Safari: MP4). */
export function recorderType(): string | undefined {
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return undefined;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A moment's trouble, asked again rather than given up: the network, or the
 * server restarting or overloaded (not a recording it refused).
 */
export function passing(e: unknown): boolean {
  if (e instanceof ApiError) return e.code === "INTERNAL" || e.code === "SERVICE_UNAVAILABLE";
  return !(e instanceof Error && e.message.startsWith("The file is too large"));
}

/** How long a piece is sent (or asked to be read) again through a moment's trouble: longer than HyPlug takes to restart in an update. */
export const PASSING_MS = 3 * 60 * 1000;
/** The longest wait between two tries. */
const MOST_BETWEEN_MS = 15_000;

/**
 * A piece not read for a passing reason (the server restarting or busy, the
 * network): it can be sent again. id: the server kept its recording and can
 * read it again (retryPiece); null: send the recording itself.
 */
export class NotReadYet extends Error {
  constructor(message: string, readonly id: string | null) {
    super(message);
    this.name = "NotReadYet";
  }
}

/** Asks until it answers, through a moment's trouble (with growing pauses), for passingMs at most. */
async function throughTrouble<T>(ask: () => Promise<T>, cancelled: () => boolean, passingMs: number, id: string | null): Promise<T> {
  const until = Date.now() + passingMs;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await ask();
    } catch (e) {
      if (!passing(e) || cancelled()) throw e;
      if (Date.now() >= until) throw new NotReadYet(e instanceof Error ? e.message : "The server is not answering.", id);
      await wait(Math.min(MOST_BETWEEN_MS, 1000 * 2 ** attempt));
    }
  }
}

/**
 * A piece sent to be read, sent again after a moment's trouble (for
 * passingMs: a server restarting in an update answers again within it;
 * then NotReadYet). giveUpMs: how long its words are waited for (the server
 * does not read it after that). keep: a part of a recorded call, kept by the
 * server to read again should it not be read in time (retryPiece).
 */
export async function uploadPiece(blob: Blob, language: DictationLanguage, cancelled: () => boolean, giveUpMs = GIVE_UP_MS,
  passingMs = PASSING_MS, keep = false): Promise<Schemas["Dictation"]> {
  return throughTrouble(() => uploadDictation(blob, language, giveUpMs / 1000, keep), cancelled, passingMs, null);
}

/** A piece the server kept (not read for a passing reason), asked to be read again. */
export async function retryPiece(id: string, cancelled: () => boolean, giveUpMs = GIVE_UP_MS, passingMs = PASSING_MS): Promise<Schemas["Dictation"]> {
  return throughTrouble(async () => unwrap(await api.POST("/v1/dictations/{dictationId}/retry", {
    params: { path: { dictationId: id } }, body: { waitSeconds: Math.round(giveUpMs / 1000) },
  })), cancelled, passingMs, id);
}

/** Asks for the dictation until it is read; its text, or throws why not (NotReadYet: it can be sent again). */
export async function readText(id: string, cancelled: () => boolean, giveUpMs = GIVE_UP_MS): Promise<string | null> {
  const until = Date.now() + giveUpMs;
  while (Date.now() < until) {
    await wait(ASK_EVERY_MS);
    if (cancelled()) return null;
    let d: Schemas["Dictation"];
    try {
      d = unwrap(await api.GET("/v1/dictations/{dictationId}", { params: { path: { dictationId: id } } }));
    } catch (e) {
      if (passing(e)) continue; // asked again in a moment
      throw e;
    }
    if (d.status === "done") return d.text ?? "";
    if (d.status === "failed" && d.silent) return ""; // nothing said in it: a pause, not a loss
    if (d.status === "failed" && d.retryable) throw new NotReadYet(d.error ?? "Not read in time.", id); // kept: read again when asked
    if (d.status === "failed") throw new Error(d.error ?? "The recording could not be read: try again, or type it.");
  }
  throw new NotReadYet("The speech reader is not answering (is the AI worker running?): type it for now.", null);
}

/**
 * A piece's words: sent and read (or, kept: the id of one the server kept,
 * read again; sent afresh when it no longer can be). Throws why not
 * (NotReadYet: a passing reason, it can be sent again).
 */
export async function readPiece(blob: Blob, language: DictationLanguage, cancelled: () => boolean, giveUpMs = GIVE_UP_MS,
  kept: string | null = null): Promise<string | null> {
  let id: string | null = null;
  if (kept) {
    try {
      id = (await retryPiece(kept, cancelled, giveUpMs)).id;
    } catch (e) {
      if (e instanceof NotReadYet || cancelled()) throw e; // still trouble: not sent twice
      // no longer kept (deleted within the hour, or being read after all): sent afresh
    }
  }
  id ??= (await uploadPiece(blob, language, cancelled, giveUpMs, PASSING_MS, true)).id; // a call's part: kept to read again
  return readText(id, cancelled, giveUpMs);
}

/** A sound context to hear the pauses (made within the click: one made later may stay silent); null when there is none. */
function hearing(): AudioContext | null {
  try {
    return typeof AudioContext === "function" ? new AudioContext() : null;
  } catch {
    return null;
  }
}

/** Closes a sound context (one already closed, or a browser's that cannot, is left be). */
function letGo(audio: AudioContext | null) {
  try {
    void audio?.close().catch(() => undefined);
  } catch {
    // nothing to close
  }
}

/** One recording's pieces: how many started, which is next to hand over, what each said. */
type Run = { sent: number; next: number; texts: Map<number, string>; said: string[]; bytes: number; reading: number; stopped: boolean; error: string | null };

/**
 * onText gets the whole of what was said once it is all read; onPiece, when
 * given, gets the words as they are read (each call the next words, in
 * order), while the person still speaks.
 */
export function useDictation(onText: (text: string) => void, onPiece?: (text: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  // Going elsewhere keeps the page while the words are recorded or read (kept until looked at).
  useHoldPage(state === "recording" ? WORDS_SPOKEN : state === "reading" ? WORDS_READ : null);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [language, setLanguage] = useState<DictationLanguage>(savedLanguage);
  const live = useRef<{ stream: MediaStream; audio: AudioContext | null; recording: Recording } | null>(null);
  const run = useRef<Run | null>(null);
  const gone = useRef(false);
  const handler = useRef({ onText, onPiece });
  useEffect(() => { handler.current = { onText, onPiece }; }, [onText, onPiece]);

  const release = (l: { stream: MediaStream; audio: AudioContext | null; recording: Recording }) => {
    l.recording.stop(); // the last piece is handed over
    for (const t of l.stream.getTracks()) t.stop(); // the microphone light goes off
    letGo(l.audio);
  };
  useEffect(() => {
    gone.current = false; // mounted (again: React's development mode mounts twice)
    return () => {
      gone.current = true; // closed meanwhile: nothing is put in
      const l = live.current;
      live.current = null;
      if (l) release(l);
    };
  }, []);
  // Blocked for this site: the browser may not ask again, so the message goes
  // as soon as the person allows it (the next press of the mic works).
  useEffect(() => (error === MIC_BLOCKED ? whenMicAllowed(() => { setError(null); }) : undefined), [error]);

  // The pieces read so far, in order (one read early waits for the one
  // before it); once stopped and all are read, the whole is handed over.
  const flush = (r: Run) => {
    if (gone.current || run.current !== r) return;
    const ready: string[] = [];
    while (r.texts.has(r.next)) {
      const text = (r.texts.get(r.next) ?? "").trim();
      r.texts.delete(r.next);
      r.next += 1;
      if (text) ready.push(text);
    }
    if (ready.length > 0) {
      r.said.push(...ready);
      handler.current.onPiece?.(ready.join(" ")); // together: words read at once go in at once
    }
    if (!r.stopped || r.next !== r.sent) return;
    run.current = null;
    setState("idle");
    const whole = r.said.join(" ");
    if (r.bytes === 0) setError("Nothing was recorded: check the microphone.");
    else if (r.error) setError(r.error);
    else if (!whole) setError(NOTHING_HEARD_MIC);
    if (whole) handler.current.onText(whole);
  };

  const send = async (r: Run, blob: Blob, index: number, lang: DictationLanguage) => {
    r.reading += 1;
    try {
      r.bytes += blob.size;
      if (blob.size === 0) { r.texts.set(index, ""); return; }
      const d = await uploadPiece(blob, lang, () => gone.current || run.current !== r);
      r.texts.set(index, (await readText(d.id, () => gone.current || run.current !== r)) ?? "");
    } catch (e) {
      r.texts.set(index, ""); // the rest still comes in
      r.error ??= e instanceof Error ? e.message : "The recording could not be read.";
    } finally {
      r.reading -= 1;
      flush(r);
    }
  };

  const stop = () => {
    const l = live.current;
    const r = run.current;
    if (!l || !r) return;
    live.current = null;
    r.stopped = true;
    setState("reading");
    release(l);
    flush(r); // done now if every piece is in already
  };

  useEffect(() => {
    if (state !== "recording") return undefined;
    const started = Date.now();
    const tick = setInterval(() => {
      const ms = Date.now() - started;
      setSeconds(Math.floor(ms / 1000));
      if (ms >= MAX_MS) stop();
    }, 250);
    return () => { clearInterval(tick); };
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps -- stop reads refs only

  const start = async () => {
    setError(null);
    setSeconds(0);
    setState("starting");
    // Made within the click (one made later may stay silent): it hears the pauses.
    const audio = hearing();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      letGo(audio);
      setState("idle");
      setError(micProblem(e));
      return;
    }
    if (gone.current) {
      for (const t of stream.getTracks()) t.stop();
      letGo(audio);
      return;
    }
    const r: Run = { sent: 0, next: 0, texts: new Map(), said: [], bytes: 0, reading: 0, stopped: false, error: null };
    run.current = r;
    const lang = language;
    const recording = recordPieces(stream, {
      type: recorderType(), level: loudness(audio, stream),
      busy: () => r.reading > 0, // the last piece not read yet: the next one grows
      onStart: () => { r.sent += 1; },
      onPiece: (blob, index) => { if (!gone.current) void send(r, blob, index, lang); },
      onEnded: () => { if (run.current === r) stop(); }, // the microphone taken away: what was said is written in
    });
    live.current = { stream, audio, recording };
    setState("recording");
  };

  const pickLanguage = (l: DictationLanguage) => { setLanguage(l); saveLanguage(l); };

  return { state, error, seconds, language, pickLanguage, start, stop, clearError: () => { setError(null); } };
}
