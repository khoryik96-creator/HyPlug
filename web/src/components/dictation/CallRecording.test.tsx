import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { fakeMicPermission, ok, renderWithClient, sentBody } from "../../test-utils";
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
/** sound: the call's sound was shared; refused: the browser's error for the mic (once). */
function browser({ sound = true, refused }: { sound?: boolean; refused?: DOMException } = {}) {
  shared = sound ? [track("video"), track("audio")] : [track("video")];
  const mic = vi.fn().mockResolvedValue({ getTracks: () => [track("audio")] });
  if (refused) mic.mockRejectedValueOnce(refused);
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
  Reflect.deleteProperty(navigator, "permissions");
});

describe("recording a call, both sides", () => {
  it("says when the computer blocks the microphone, and stops sharing", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0");
    browser({ refused: new DOMException("Permission denied by system", "NotAllowedError") });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Windows is blocking the microphone");
    for (const t of shared) expect(t.stop).toHaveBeenCalled();
  });

  it("says the mic is blocked for this site, and clears that once it is allowed", async () => {
    const site = fakeMicPermission("denied");
    const { mic } = browser({ refused: new DOMException("Permission denied", "NotAllowedError") });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The microphone is blocked for this site");
    await waitFor(() => { expect(site.query).toHaveBeenCalled(); });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    act(() => { site.set("granted"); });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect(await screen.findByRole("button", { name: "End" })).toBeTruthy();
    expect(mic).toHaveBeenCalledTimes(2);
  });

  it("says how to share the call's sound when none was shared, and asks nothing more", async () => {
    const { mic } = browser({ sound: false });
    renderWithClient(<Screen />);
    const how = screen.getByRole("button", { name: "How to share the call" }); // folded: only when asked
    expect(screen.queryByText(/Also share tab audio/)).toBeNull();
    expect(how.getAttribute("aria-controls")).toBeNull(); // nothing to point at yet
    fireEvent.click(how);
    expect(how.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(how.getAttribute("aria-controls") ?? "")?.textContent)
      .toMatch(/tab.*Also share tab audio.*Entire screen.*Share system audio/);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    expect(mayLeave()).toBe(false); // the last minute is still being written in
    expect(ask).toHaveBeenCalledWith("A call is being recorded here. Leave and lose it?");
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
    await waitFor(() => { expect(mayLeave()).toBe(true); }); // the guard goes once the page has caught up
  });

  it("ends by itself when the call is as long as a whole call may be", async () => {
    browser();
    const { sortAsked } = server(["word ".repeat(CALL_TEXT_LIMIT / 5 + 1)]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes, and fills it
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); }, { timeout: 8000 });
    expect(screen.queryByRole("button", { name: "End" })).toBeNull();
  }, 15000);

  it("offers to stop waiting when the last minutes are slow, and sorts what is in", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", null], false); // the speech reader stopped
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await screen.findByText(/Reading the call…/);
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
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sound cannot be recorded on this computer");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled).toBe(false);
  });

  it("keeps what was just typed when a piece comes in before the page shows it, and sorts it with the call", async () => {
    browser();
    const { sortAsked } = server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen slow />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    fireEvent.change(screen.getByRole("textbox", { name: /Call notes/ }), { target: { value: "Typed:" } });
    fireEvent.click(screen.getByRole("button", { name: "End" })); // the piece comes in at once
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 }); // the call's words
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 0) as { text: string }).text).toBe("Typed: Hello, is this Nurul?"); // the typed words too
  });

  it("writes the call in a minute at a time, in order, then sorts it and keeps it whole", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", "No growth since the merger."]);
    const sorted = vi.fn();
    renderWithClient(<Screen onSorted={sorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect(await screen.findByText(/Recording · 0:0/)).toBeTruthy();
    expect(mixed).toHaveBeenCalledTimes(2); // the call's sound and the mic, mixed
    expect(screen.queryByRole("button", { name: "Speak the call notes" })).toBeNull(); // the mic is in use

    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes
    expect(recorders).toHaveLength(2);
    expect(recorders[1]?.state).toBe("recording"); // the next minute started before the first stopped
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    expect(await screen.findByText(/Reading the call…/)).toBeTruthy();
    for (const t of shared) expect(t.stop).toHaveBeenCalled();

    await waitFor(() => { expect(sorted).toHaveBeenCalled(); }, { timeout: 8000 });
    const kept = "So what made you look? No growth since the merger.";
    expect(sortAsked).toHaveBeenCalledWith("/v1/dictations/sorts", { body: { text: kept, sections: [{ key: "rfl", label: "RFL" }], kind: "call" } });
    expect(screen.getByTestId("kept").textContent).toBe(kept); // the minutes in the call's order
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe(""); // the box empties
    expect((await screen.findByText(/call sorted into the boxes/)).textContent).toContain("1-min call");
    expect(screen.getByText(/Full call · 1 min/)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Keep the full call" }));
    expect(screen.getByTestId("kept").textContent).toBe(""); // unticked: not kept
  });

  it("ends when the browser's Stop sharing is pressed", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    act(() => { shared[1]?.ended?.(); });
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
  });

  it("does not offer to keep the call for a role that cannot save sensitive notes", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen canKeep={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    expect(await screen.findByText(/Not kept: your role cannot save sensitive notes/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Keep the full call" })).toBeNull();
    expect(screen.getByTestId("kept").textContent).toBe("");
  });

  it("sorts the call into the boxes as it goes, keeps the whole call, and sorts only what is left at End", async () => {
    browser();
    const first = "So what made you look for a move? There has been no growth since the merger and the team keeps shrinking.";
    const { sortAsked } = server([first, "Notice is one month."], false);
    const onSorted = vi.fn();
    renderWithClient(<Screen onSorted={onSorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first piece goes
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); }, { timeout: 8000 });
    expect(screen.getByRole("button", { name: "End" })).toBeTruthy(); // sorted while the call goes on
    expect(sentBody(sortAsked, 0)).toMatchObject({ text: first, kind: "call" });
    await waitFor(() => { expect(onSorted).toHaveBeenCalledTimes(1); }, { timeout: 4000 });

    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 1) as { text: string }).text).toBe("Notice is one month."); // only what was left
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${first} Notice is one month.`); }); // the whole call
    expect(await screen.findByText(/call sorted into the boxes/, {}, { timeout: 4000 })).toBeTruthy();
  }, 20000);
});
