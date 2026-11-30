// Speaking instead of typing: records from the microphone, sends the
// recording to the server (read by the speech model there, then deleted),
// and hands back the text. One recording at a time, at most ten minutes.
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { uploadDictation } from "../../api/files";
import { useHoldPage } from "../keptPages";
import { MIC_BLOCKED, micProblem, whenMicAllowed } from "./micProblem";

export type DictationLanguage = Schemas["DictationLanguage"];
export type DictationState = "idle" | "starting" | "recording" | "reading";

const MAX_MS = 10 * 60 * 1000; // the server reads at most ten minutes at once
const ASK_EVERY_MS = 1000;
const GIVE_UP_MS = 3 * 60 * 1000; // a recording takes seconds to read: the worker is likely down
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

/** Asks for the dictation until it is read; its text, or throws why not. */
export async function readText(id: string, cancelled: () => boolean, giveUpMs = GIVE_UP_MS): Promise<string | null> {
  const until = Date.now() + giveUpMs;
  while (Date.now() < until) {
    await wait(ASK_EVERY_MS);
    if (cancelled()) return null;
    const d = unwrap(await api.GET("/v1/dictations/{dictationId}", { params: { path: { dictationId: id } } }));
    if (d.status === "done") return d.text ?? "";
    if (d.status === "failed") throw new Error(d.error ?? "The recording could not be read: try again, or type it.");
  }
  throw new Error("The speech reader is not answering (is the AI worker running?): type it for now.");
}

export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  // Going elsewhere keeps the page while the words are recorded or read (kept until looked at).
  useHoldPage(state === "recording" ? "Your words are being recorded" : state === "reading" ? "Your words are being read" : null);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [language, setLanguage] = useState<DictationLanguage>(savedLanguage);
  const recorder = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  const handler = useRef(onText);
  useEffect(() => { handler.current = onText; }, [onText]);

  useEffect(() => {
    gone.current = false; // mounted (again: React's development mode mounts twice)
    return () => {
      gone.current = true; // closed meanwhile: nothing is put in
      const r = recorder.current;
      if (r && r.state !== "inactive") r.stop();
    };
  }, []);
  // Blocked for this site: the browser may not ask again, so the message goes
  // as soon as the person allows it (the next press of the mic works).
  useEffect(() => (error === MIC_BLOCKED ? whenMicAllowed(() => { setError(null); }) : undefined), [error]);

  useEffect(() => {
    if (state !== "recording") return undefined;
    const started = Date.now();
    const tick = setInterval(() => {
      const ms = Date.now() - started;
      setSeconds(Math.floor(ms / 1000));
      if (ms >= MAX_MS) recorder.current?.stop();
    }, 250);
    return () => { clearInterval(tick); };
  }, [state]);

  const send = async (blob: Blob, lang: DictationLanguage) => {
    setState("reading");
    try {
      const d = await uploadDictation(blob, lang);
      const text = await readText(d.id, () => gone.current);
      if (text && !gone.current) handler.current(text.trim());
    } catch (e) {
      if (!gone.current) setError(e instanceof Error ? e.message : "The recording could not be read.");
    } finally {
      if (!gone.current) setState("idle");
    }
  };

  const start = async () => {
    setError(null);
    setSeconds(0);
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      setState("idle");
      setError(micProblem(e));
      return;
    }
    const type = recorderType();
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    r.onstop = () => {
      for (const t of stream.getTracks()) t.stop(); // the microphone light goes off
      recorder.current = null;
      if (gone.current) return;
      const blob = new Blob(chunks, { type: r.mimeType || type || "audio/webm" });
      if (blob.size === 0) { setState("idle"); setError("Nothing was recorded: check the microphone."); return; }
      void send(blob, language);
    };
    recorder.current = r;
    r.start();
    setState("recording");
  };

  const stop = () => { recorder.current?.stop(); };

  const pickLanguage = (l: DictationLanguage) => { setLanguage(l); saveLanguage(l); };

  return { state, error, seconds, language, pickLanguage, start, stop, clearError: () => { setError(null); } };
}
