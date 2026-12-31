// A browser that records and shares a call's sound, and a server that reads
// and sorts it, for the call tests (CallRecording, CallSortWhenAsked).
import { cleanup } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, vi } from "vitest";

import { api } from "../../api/client";
import { ok } from "../../test-utils";
import { CallTranscript } from "./CallTranscript";
import { type KeptCall, KeptCallBox } from "./RecordCall";
import type { SortedCall } from "./sortedCall";

// A browser that can share a call's sound: each recorder is one part of the
// call, handed over (as a recording) when it stops.
export const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static isTypeSupported = (t: string) => t === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown) { recorders.push(this); }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([`part ${String(recorders.indexOf(this) + 1)}`], { type: "audio/webm" }) });
    this.onstop?.();
  }
}
export const mixed = vi.fn();
export const played = vi.fn(); // sound sent to the speakers (a tab the companion hears)
export const events: string[] = []; // what happened, in order
/** Chrome keeps a page's sound off until it was clicked (a shortcut's call then cannot be recorded). */
export const sound = { blocked: false };
export class FakeAudioContext {
  destination = { speakers: true };
  get state() { return sound.blocked ? "suspended" : "running"; }
  constructor() { events.push("sound context"); }
  createMediaStreamDestination() { return { stream: { getTracks: () => [] } }; }
  createMediaStreamSource(s: unknown) { return { connect: (to: unknown) => { if (to === this.destination) played(s); else mixed(s); } }; }
  resume() { return Promise.resolve(); }
  close() { events.push("sound context closed"); return Promise.resolve(); }
}
class FakeMediaStream { constructor(public tracks: unknown[]) {} getTracks() { return this.tracks; } }

type Track = {
  kind: string; stop: () => void; addEventListener: (e: string, f: () => void) => void; ended?: () => void; readyState?: string;
  getSettings?: () => { displaySurface?: string };
};
const track = (kind: string, surface?: string): Track => {
  const t: Track = { kind, stop: vi.fn(), addEventListener: (_e, f) => { t.ended = f; } };
  if (surface) t.getSettings = () => ({ displaySurface: surface });
  return t;
};
export let shared: Track[] = [];
/** sound: the call's sound was shared; refused: the browser's error for the mic (once); surface: what was shared
 *  ("browser": a tab, "window", "monitor"; left out: the browser does not say). */
export function browser({ sound = true, refused, surface }: { sound?: boolean; refused?: DOMException; surface?: string } = {}) {
  shared = sound ? [track("video", surface), track("audio")] : [track("video", surface)];
  const mic = vi.fn().mockResolvedValue({ getTracks: () => [track("audio")] });
  if (refused) mic.mockRejectedValueOnce(refused);
  // The call's sound handed over by the companion's shortcut (a tab's, or the screen's), else the microphone.
  const handed = (c: { audio?: { mandatory?: { chromeMediaSource?: string } } }) => {
    const from = c.audio?.mandatory?.chromeMediaSource;
    if (!from) return mic(c) as Promise<unknown>;
    events.push(`${from} handed over`);
    return Promise.resolve({ getTracks: () => shared, getAudioTracks: () => shared.filter((t) => t.kind === "audio") });
  };
  const getUserMedia = vi.fn().mockImplementation(handed);
  const getDisplayMedia = vi.fn().mockImplementation(() => {
    events.push("share picked");
    return Promise.resolve({ getTracks: () => shared, getAudioTracks: () => shared.filter((t) => t.kind === "audio") });
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, getDisplayMedia } });
  return { mic, getUserMedia, getDisplayMedia };
}

/**
 * The server: each part read into words (null: never read); with two, part 1
 * only once part 2 is (out of order). sorted: how the AI's sort is going
 * (nothing: done, with no words in it).
 */
export function server(words: (string | null)[], outOfOrder = true, sorted: () => "sorting" | "done" | "nothing" | "failed" = () => "done") {
  let uploads = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    uploads += 1;
    return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(uploads)}`, status: "reading", language: "en",
      text: null, error: null, seconds: null, createdAt: "" }), { status: 202 }));
  });
  const read = new Set<string>();
  const sortAsked = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
  vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
    if (path === "/v1/dictations/sorts/{sortId}") {
      const how = sorted();
      const status = how === "nothing" ? "done" : how;
      return Promise.resolve(ok({ id: "dso_1", status, sections: how === "done" ? [{ key: "rfl", text: "No growth since the merger." }] : [],
        other: status === "done" ? "" : null, error: status === "failed" ? "The AI is off." : null }));
    }
    const id = opts.params.path.dictationId ?? "";
    const n = Number(id.replace("dic_", ""));
    const done = words[n - 1] !== null && (!outOfOrder || n !== 1 || words.length === 1 || read.has("dic_2"));
    if (done) read.add(id);
    return Promise.resolve(ok({ id, status: done ? "done" : "reading", language: "en", text: done ? words[n - 1] : null, error: null, seconds: 60, createdAt: "" }));
  }) as never);
  return { sortAsked };
}

/**
 * HyPlug away (restarting in an update) while down says so: what is asked of
 * it or sent to it (path) is answered by the gateway before it, with a page.
 */
export function away(down: (path: string) => boolean) {
  const badGateway = () => Promise.resolve({ data: undefined, error: "<html>502 Bad Gateway</html>", response: new Response(null, { status: 502 }) });
  for (const method of ["GET", "POST"] as const) {
    const answer = vi.mocked(api[method]).getMockImplementation() as unknown as (path: string, o: unknown) => Promise<unknown>;
    vi.spyOn(api, method).mockImplementation(((path: string, o: unknown) => (down(path) ? badGateway() : answer(path, o))) as never);
  }
}

export function Screen({ onSorted = vi.fn(), onBusy, canKeep = true, slow = false }: {
  onSorted?: (s: SortedCall) => void; onBusy?: (why: string | null) => void; canKeep?: boolean; slow?: boolean;
}) {
  const [v, setV] = useState("");
  // slow: the page takes a moment to show what was typed (a busy page)
  const show = (x: string) => { if (slow) setTimeout(() => { setV(x); }, 30); else setV(x); };
  const [call, setCall] = useState<KeptCall | null>(null);
  return (
    <>
      <CallTranscript value={v} onValue={show} sections={[{ key: "rfl", label: "RFL" }]} dictate onSorted={onSorted}
        call={call} onCall={setCall} canKeep={canKeep} onBusy={onBusy} />
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <output data-testid="kept">{call?.keep ? call.text : ""}</output>
    </>
  );
}

/** Each test starts with a browser that can record and share a call's sound, and leaves nothing behind. */
export function fakeCallBrowser() {
  beforeEach(() => {
    recorders.length = 0;
    events.length = 0;
    mixed.mockClear();
    played.mockClear();
    sound.blocked = false;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("MediaStream", FakeMediaStream);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "permissions");
  });
}
