import { useEffect, useRef, useState } from "react";

// Bola reads its answers out loud (1.223.0), when the recruiter turns it on in
// the chat's header (remembered in this browser). Only the computer's own
// voices are used (a voice the browser sends to an online service would take
// candidates' names with it), so where the computer has none the switch says
// so instead.

const KEY = "hyplug.bola.voice";

/** Whether reading aloud was turned on in this browser. */
export function savedVoiceOn(): boolean {
  try { return localStorage.getItem(KEY) === "on"; } catch { return false; }
}

export function saveVoiceOn(on: boolean) {
  try { if (on) localStorage.setItem(KEY, "on"); else localStorage.removeItem(KEY); } catch { /* private window: not kept */ }
}

const synth = (): SpeechSynthesis | null =>
  typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : null;

// A recording running on the page (Bola's mic, a dictation, a call being
// recorded) would take Bola's voice in with it, and on a call the other person
// would hear it: Bola stays silent while one runs, and stops when one starts.
const RECORDING = ".dictate-mic.on, .recording-bar";
const STARTS_RECORDING = ".dictate-mic, .record-call-start, .record-call-device";
const recording = () => document.querySelector(RECORDING) !== null;

/** The computer's own English voice to read with (British or Malaysian first), or null when it has none. */
export function pickVoice<V extends Pick<SpeechSynthesisVoice, "lang" | "localService" | "default">>(voices: readonly V[]): V | null {
  const own = voices.filter((v) => v.localService);
  const lang = (v: { lang: string }) => v.lang.toLowerCase().replace("_", "-");
  for (const want of ["en-gb", "en-my", "en-sg", "en-au", "en-us"]) {
    const v = own.find((x) => lang(x) === want);
    if (v) return v;
  }
  return own.find((v) => lang(v).startsWith("en")) ?? own.find((v) => v.default) ?? own[0] ?? null;
}

/**
 * An answer as it is read out: the marks that only matter on screen ("**",
 * "#", "- " before a point, a link's address) are left out, and each point or
 * line ends with a stop so the voice pauses there.
 */
export function spoken(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|#)[^)]*\)/g, "$1") // [Dana Lim](#/candidates/…): only its words
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim())
    .filter((l) => l !== "")
    .map((l) => (/[.!?:;]$/.test(l) ? l : `${l}.`))
    .join(" ");
}

/**
 * The sentences of a spoken answer (1.243.0), each read as soon as it is
 * there: an answer comes a sentence or a few at a time while the AI writes,
 * and a short sentence starts sooner than a long answer would. A colon or a
 * semicolon goes on in the same breath.
 */
export function sentences(words: string): string[] {
  return words.split(/(?<=[.!?…]["')\]]*)\s+/).map((w) => w.trim()).filter((w) => w !== "");
}

type Answer = { id: string; status: string; answer?: string | null };
/** The answer being read: what of it was said so far (null: silenced, the rest not read). */
type Reading = { current: { id: string; said: string | null } | null };

/** Stops at once, and the rest of the answer being read is not read. */
function silence(reading: Reading) {
  synth()?.cancel();
  if (reading.current) reading.current.said = null;
}

/** Each sentence queued by the browser: it follows the one before. */
function speak(s: SpeechSynthesis, voice: SpeechSynthesisVoice, all: string[]) {
  for (const words of all) {
    const u = new SpeechSynthesisUtterance(words);
    u.voice = voice;
    u.lang = voice.lang;
    s.speak(u);
  }
}

/**
 * Reading aloud for Bola's chat: `on` and `turn` for the switch, `missing`
 * while it is switched on where the computer has no voice of its own (it reads
 * once one comes), `shown` whether the browser can speak, and `hush` to stop
 * at once (a new question). An answer the chat waits for is read as it comes
 * (1.243.0: its first sentence while the AI still writes the rest, then each
 * one after it), unless a recording is running; answers already there when
 * the chat opens are not. `tell` reads one that came at once, HyPlug's own
 * (1.299.0), when its words are there.
 */
export function useBolaVoice(answers: readonly Answer[] | undefined, textOf: (id: string) => string) {
  const [on, setOn] = useState(savedVoiceOn);
  const [missing, setMissing] = useState(false); // switched on where the computer has no voice of its own
  const [voices, setVoices] = useState(() => synth()?.getVoices() ?? []);
  const waiting = useRef(new Set<string>()); // answers seen waiting for the AI, read as they come
  const reading = useRef<{ id: string; said: string | null } | null>(null); // the answer being read, and what of it was said
  const told = useRef<string | null>(null); // the last one read by tell: none asked before it is read after it
  const text = useRef(textOf);
  useEffect(() => { text.current = textOf; });
  useEffect(() => { // voices load after the page in some browsers
    const s = synth();
    if (!s) return;
    const load = () => { setVoices(s.getVoices()); };
    s.addEventListener("voiceschanged", load);
    return () => { s.removeEventListener("voiceschanged", load); };
  }, []);
  const voice = pickVoice(voices);
  const quiet = () => { silence(reading); };
  useEffect(() => () => { synth()?.cancel(); }, []); // the chat closed: it stops
  useEffect(() => { // a recording starting anywhere (Bola's mic too, by mouse or keyboard): it stops
    const starts = (e: Event) => { if (e.target instanceof Element && e.target.closest(STARTS_RECORDING)) silence(reading); };
    document.addEventListener("click", starts, true);
    return () => { document.removeEventListener("click", starts, true); };
  }, []);
  useEffect(() => {
    let newest: Answer | null = null; // answers come newest first: only the newest with words is read
    for (const a of answers ?? []) {
      if (a.id === told.current) break;
      if (a.status === "queued") waiting.current.add(a.id);
      if (!waiting.current.has(a.id)) continue;
      const words = a.status === "done" || (a.status === "queued" && a.answer);
      if (words && !newest) newest = a;
      else if (a.status !== "queued") waiting.current.delete(a.id); // an older one done meanwhile, or failed: not read
    }
    if (!newest) return;
    if (newest.status === "done") waiting.current.delete(newest.id);
    const s = synth();
    if (!on || !voice || !s) return;
    const fresh = reading.current?.id !== newest.id;
    if (fresh) reading.current = { id: newest.id, said: "" };
    const r = reading.current;
    if (!r) return;
    if (r.said === null) return;
    if (recording()) { r.said = null; return; } // silent for this answer
    const words = spoken(text.current(newest.id));
    // What follows what was said ("Three fit:" said, "Three fit: Dana Lim." now: "Dana Lim."); an
    // answer written anew (the AI asked again) goes on after as many sentences as were said.
    const next = words.startsWith(r.said) ? sentences(words.slice(r.said.length)) : sentences(words).slice(sentences(r.said).length);
    if (next.length === 0) return;
    if (fresh) s.cancel(); // the newest answer, not one behind another
    r.said = words;
    speak(s, voice, next);
  }, [answers, on, voice]);
  const tell = (id: string, words: () => Promise<string>) => {
    told.current = id;
    if (!on || !voice) return;
    reading.current = { id, said: "" };
    void words().then((text) => {
      const s = synth(), r = reading.current;
      if (!s || r?.id !== id || r.said === null || recording()) return; // silenced meanwhile, or a newer one read
      r.said = spoken(text);
      s.cancel();
      speak(s, voice, sentences(r.said));
    });
  };
  const turn = (next: boolean) => {
    // Pressed before the browser has its voices: it stays on, and reads once they come.
    setMissing(next && !voice); setOn(next); saveVoiceOn(next); if (!next) quiet();
  };
  return { on: on && voice !== null, turn, missing: missing && voice === null, shown: synth() !== null, hush: quiet, tell };
}
