// A call recorded into a note (any record), which is then kept as a call: written in a minute
// at a time after what the note had, then, on End, only the call's words are
// written as short notes; a call that heard nothing, or fills the note, says so.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { CALL_TEXT_LIMIT, NOTHING_HEARD } from "./dictation/CallTranscript";
import { PART_MS } from "./dictation/useCallRecording";
import { Timeline } from "./Timeline";

class FakeRecorder {
  static isTypeSupported = (t: string) => t === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["part"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}
class FakeAudioContext {
  createMediaStreamDestination() { return { stream: { getTracks: () => [] } }; }
  createMediaStreamSource() { return { connect: () => undefined }; }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}
class FakeMediaStream { constructor(public tracks: unknown[]) {} getTracks() { return this.tracks; } }
const track = (kind: string) => ({ kind, stop: vi.fn(), addEventListener: vi.fn() });

// React's scheduler reads the clock it found when it loaded, not the one faked for each test.
const reactClock = performance;
const MAY: Permission[] = ["notes:read", "notes:create", "dictations:create"];
const NOTES = "- They want two CVs by Friday.\n- Interviews next week.";

/** The server: each minute of the call read as `minutes` says, the AI writing NOTES. */
function server(minutes: string[]) {
  let uploads = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    uploads += 1;
    return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(uploads)}`, status: "reading" }), { status: 202 }));
  });
  vi.spyOn(api, "GET").mockImplementation(((path: string, o?: { params: { path: Record<string, string> } }) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [], hiddenSensitive: 0 }
      : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", sections: [], other: NOTES, error: null }
        : path === "/v1/dictations/{dictationId}"
          ? { id: "dic", status: "done", text: minutes[Number((o?.params.path.dictationId ?? "").replace("dic_", "")) - 1] ?? "" }
          : { items: [] },
  ))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/dictations/sorts" ? ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }) : ok({ id: "note_1" }),
  )) as never);
}

const note = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });

/** A call note with `before` in it, the call recorded for a minute. */
async function recordAMinute(before = "") {
  renderWithClient(<Timeline subjectType="company" subjectId="cmp_1" permissions={MAY} />);
  if (before) fireEvent.change(note(), { target: { value: before } });
  fireEvent.click(screen.getByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
  await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("MediaStream", FakeMediaStream);
  const shared = [track("video"), track("audio")];
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track("audio")] }),
      getDisplayMedia: vi.fn().mockResolvedValue({ getTracks: () => shared, getAudioTracks: () => shared.filter((t) => t.kind === "audio") }),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("a call recorded into a note", () => {
  it("goes in after what the note had, and only the call is written as short notes", async () => {
    const post = server(["They want two CVs by Friday.", "Interviews next week."]);
    await recordAMinute("Called Siti.");
    await waitFor(() => { expect(note().value).toBe("Called Siti. They want two CVs by Friday."); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    expect(sentBody(post)).toEqual({ text: "They want two CVs by Friday. Interviews next week.", sections: [], kind: "note" });
    expect(note().value).toBe(`Called Siti.\n${NOTES}`);
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post.mock.calls.some((c) => c[0] === "/v1/notes")).toBe(true); });
    const saved = post.mock.calls.find((c) => c[0] === "/v1/notes")?.[1] as { body: { kind: string } } | undefined;
    expect(saved?.body.kind, "no Kind to choose: a note with a recorded call is kept as a call").toBe("call");
  }, 20000);

  it("offers Record call again once the call is written, and the next recording goes after it", async () => {
    const post = server(["They want two CVs by Friday.", "", "Interviews next week."]);
    await recordAMinute("Called Siti.");
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(note().value).toBe(`Called Siti.\n${NOTES}`); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Record call" })); // the call dropped, called back
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect((post.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/dictations/sorts")).toHaveLength(2); }, { timeout: 8000 });
    expect(sentBody(post, 1), "only the second recording is written as notes").toEqual({ text: "Interviews next week.", sections: [], kind: "note" });
    await waitFor(() => { expect(note().value).toBe(`Called Siti.\n${NOTES}\n${NOTES}`); }, { timeout: 8000 });
  }, 20000);

  it("records after the written notes when Record call is pressed the moment they land, on a slow computer", async () => {
    const post = server(["They want two CVs by Friday.", "", "Interviews next week."]);
    let now = reactClock.now();
    vi.spyOn(reactClock, "now").mockImplementation(() => (now += 10)); // every step slow: React's after-render work comes later
    await recordAMinute("Called Siti.");
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { // the notes just shown: pressed at once, before React has caught up
      expect(note().value).toBe(`Called Siti.\n${NOTES}`);
      screen.getByRole("button", { name: "Record call" }).click();
    }, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect((post.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/dictations/sorts")).toHaveLength(2); }, { timeout: 8000 });
    expect(sentBody(post, 1), "only the second recording, from where it began").toEqual({ text: "Interviews next week.", sections: [], kind: "note" });
  }, 20000);

  it("says when nothing was heard on the call, and asks the AI nothing", async () => {
    const post = server(["", ""]);
    await recordAMinute();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toContain(NOTHING_HEARD);
    expect(post).not.toHaveBeenCalledWith("/v1/dictations/sorts", expect.anything());
    // Nothing heard, nothing recorded: what is typed next is a note, never counted as a call.
    fireEvent.change(note(), { target: { value: "Left a voicemail." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post.mock.calls.some((c) => c[0] === "/v1/notes")).toBe(true); });
    const saved = post.mock.calls.find((c) => c[0] === "/v1/notes")?.[1] as { body: { kind: string } } | undefined;
    expect(saved?.body.kind).toBe("general");
  }, 20000);

  it("says the recording ended when the note is as long as it may be", async () => {
    server(["word ".repeat(CALL_TEXT_LIMIT / 5 + 1)]);
    await recordAMinute();
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toContain("The note is as long as it may be: the recording ended here.");
    expect(screen.queryByRole("button", { name: "End" })).toBeNull();
  }, 20000);
});
