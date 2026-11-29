import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { mayLeave } from "../../leaveGuard";
import { CALL_TEXT_LIMIT, CallTranscript, type SortedCall } from "./CallTranscript";
import { type KeptCall, KeptCallBox, STOP_WAITING_AFTER_MS } from "./RecordCall";
import { NO_CALL_SOUND, PART_MS } from "./useCallRecording";

// A browser that can share a call's sound: each recorder is one part of the
// call, handed over (as a recording) when it stops.
const recorders: FakeRecorder[] = [];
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
const mixed = vi.fn();
const events: string[] = []; // what happened, in order
class FakeAudioContext {
  constructor() { events.push("sound context"); }
  createMediaStreamDestination() { return { stream: { getTracks: () => [] } }; }
  createMediaStreamSource(s: unknown) { return { connect: () => { mixed(s); } }; }
  resume() { return Promise.resolve(); }
  close() { events.push("sound context closed"); return Promise.resolve(); }
}
class FakeMediaStream { constructor(public tracks: unknown[]) {} getTracks() { return this.tracks; } }

type Track = { kind: string; stop: () => void; addEventListener: (e: string, f: () => void) => void; ended?: () => void };
const track = (kind: string): Track => {
  const t: Track = { kind, stop: vi.fn(), addEventListener: (_e, f) => { t.ended = f; } };
  return t;
};
let shared: Track[] = [];
function browser({ sound = true } = {}) {
  shared = sound ? [track("video"), track("audio")] : [track("video")];
  const mic = vi.fn().mockResolvedValue({ getTracks: () => [track("audio")] });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: mic,
      getDisplayMedia: vi.fn().mockImplementation(() => {
        events.push("share picked");
        return Promise.resolve({ getTracks: () => shared, getAudioTracks: () => shared.filter((t) => t.kind === "audio") });
      }),
    },
  });
  return { mic };
}

/** The server: each part read into words (null: never read); with two, part 1 only once part 2 is (out of order). */
function server(words: (string | null)[], outOfOrder = true) {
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
      return Promise.resolve(ok({ id: "dso_1", status: "done", sections: [{ key: "rfl", text: "No growth since the merger." }], other: "", error: null }));
    }
    const id = opts.params.path.dictationId ?? "";
    const n = Number(id.replace("dic_", ""));
    const done = words[n - 1] !== null && (!outOfOrder || n !== 1 || words.length === 1 || read.has("dic_2"));
    if (done) read.add(id);
    return Promise.resolve(ok({ id, status: done ? "done" : "reading", language: "en", text: done ? words[n - 1] : null, error: null, seconds: 60, createdAt: "" }));
  }) as never);
  return { sortAsked };
}

function Screen({ onSorted = vi.fn(), canKeep = true, slow = false }: { onSorted?: (s: SortedCall) => void; canKeep?: boolean; slow?: boolean }) {
  const [v, setV] = useState("");
  // slow: the page takes a moment to show what was typed (a busy page)
  const show = (x: string) => { if (slow) setTimeout(() => { setV(x); }, 30); else setV(x); };
  const [call, setCall] = useState<KeptCall | null>(null);
  return (
    <>
      <CallTranscript value={v} onValue={show} sections={[{ key: "rfl", label: "RFL" }]} dictate onSorted={onSorted}
        call={call} onCall={setCall} canKeep={canKeep} />
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <output data-testid="kept">{call?.keep ? call.text : ""}</output>
    </>
  );
}

beforeEach(() => {
  recorders.length = 0;
  events.length = 0;
  mixed.mockClear();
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
});

describe("recording a call, both sides", () => {
  it("says how to share the call's sound when none was shared, and asks nothing more", async () => {
    const { mic } = browser({ sound: false });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    expect((await screen.findByRole("alert")).textContent).toContain(NO_CALL_SOUND);
    expect(mic).not.toHaveBeenCalled();
    expect(shared[0]?.stop).toHaveBeenCalled(); // the screen is no longer shared
    // Made at the click, before the picker (a context made after it may stay
    // silent), and let go when nothing could be recorded.
    expect(events).toEqual(["sound context", "share picked", "sound context closed"]);
    expect(NO_CALL_SOUND).toContain("Chrome or Edge"); // Firefox never shares a call's sound
  });

  it("asks before leaving the page while recording, and not once the call is in", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<Screen />);
    expect(mayLeave()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    fireEvent.click(await screen.findByRole("button", { name: "End and sort" }));
    expect(mayLeave()).toBe(false); // the last minute is still being written in
    expect(ask).toHaveBeenCalledWith("A call is being recorded here. Leave and lose it?");
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
    await waitFor(() => { expect(mayLeave()).toBe(true); }); // the guard goes once the page has caught up
  });

  it("ends by itself when the call is as long as a whole call may be", async () => {
    browser();
    const { sortAsked } = server(["word ".repeat(CALL_TEXT_LIMIT / 5 + 1)]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "End and sort" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes, and fills it
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); }, { timeout: 8000 });
    expect(screen.queryByRole("button", { name: "End and sort" })).toBeNull();
  }, 15000);

  it("offers to stop waiting when the last minutes are slow, and sorts what is in", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", null], false); // the speech reader stopped
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "End and sort" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    fireEvent.click(screen.getByRole("button", { name: "End and sort" }));
    await screen.findByText("Writing in the last minute…");
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull(); // not at once: a minute takes a while
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_WAITING_AFTER_MS); });
    fireEvent.click(await screen.findByRole("button", { name: "Stop waiting" }));
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("So what made you look?"); }, { timeout: 8000 });
    expect(sortAsked).toHaveBeenCalled();
  }, 15000);

  it("says so when this computer has no sound to record, and is ready to try again", async () => {
    browser();
    vi.stubGlobal("AudioContext", vi.fn(() => { throw new Error("NotSupportedError"); }));
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sound cannot be recorded on this computer");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start recording" }).disabled).toBe(false);
  });

  it("keeps what was just typed when a minute comes in before the page shows it", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen slow />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "End and sort" });
    fireEvent.change(screen.getByRole("textbox", { name: /Call notes/ }), { target: { value: "Typed:" } });
    fireEvent.click(screen.getByRole("button", { name: "End and sort" })); // the minute comes in at once
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Typed: Hello, is this Nurul?"); }, { timeout: 8000 });
  });

  it("writes the call in a minute at a time, in order, then sorts it and keeps it whole", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", "No growth since the merger."]);
    const sorted = vi.fn();
    renderWithClient(<Screen onSorted={sorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    expect(await screen.findByText(/Recording both sides · 0:0/)).toBeTruthy();
    expect(mixed).toHaveBeenCalledTimes(2); // the call's sound and the mic, mixed
    expect(screen.queryByRole("button", { name: "Speak the call notes" })).toBeNull(); // the mic is in use

    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes
    expect(recorders).toHaveLength(2);
    expect(recorders[1]?.state).toBe("recording"); // the next minute started before the first stopped
    fireEvent.click(screen.getByRole("button", { name: "End and sort" }));
    expect(await screen.findByText("Writing in the last minute…")).toBeTruthy();
    for (const t of shared) expect(t.stop).toHaveBeenCalled();

    await waitFor(() => { expect(sorted).toHaveBeenCalled(); }, { timeout: 8000 });
    const kept = "So what made you look? No growth since the merger.";
    expect(sortAsked).toHaveBeenCalledWith("/v1/dictations/sorts", { body: { text: kept, sections: [{ key: "rfl", label: "RFL" }], kind: "call" } });
    expect(screen.getByTestId("kept").textContent).toBe(kept); // the minutes in the call's order
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe(""); // the box empties
    expect((await screen.findByText(/call is sorted into the boxes below/)).textContent).toContain("The 1-minute call");
    expect(screen.getByText(/Full call · 1 min/)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Keep the full call with this note" }));
    expect(screen.getByTestId("kept").textContent).toBe(""); // unticked: not kept
  });

  it("ends when the browser's Stop sharing is pressed", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "End and sort" });
    act(() => { shared[1]?.ended?.(); });
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
  });

  it("does not offer to keep the call for a role that cannot save sensitive notes", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen canKeep={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    fireEvent.click(await screen.findByRole("button", { name: "End and sort" }));
    expect(await screen.findByText(/Not kept: your role cannot save sensitive notes/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Keep the full call with this note" })).toBeNull();
    expect(screen.getByTestId("kept").textContent).toBe("");
  });
});
