// Speech goes to HyPlug's server in short pieces cut at pauses, and the words
// come back into the box while the person still speaks; stopping leaves only
// the last piece to read, and what was said is tidied or sorted once, whole.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { DictationTextarea } from "./Dictate";
import { BUSY_MAX_MS, PIECE_MAX_MS, PIECE_MIN_MS, recordPieces } from "./pieces";
import { TYPED_EVENT } from "../typedHold";

const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() { recorders.push(this); }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([`piece ${String(recorders.indexOf(this))}`], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

beforeEach(() => {
  recorders.length = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("speech in short pieces", () => {
  it("ends a piece at the first pause once it is long enough, and at the longest whatever is said", async () => {
    let loud = 0.2;
    const pieces: number[] = [];
    const started: number[] = [];
    const rec = recordPieces({} as MediaStream, { level: () => loud, onStart: (i) => started.push(i), onPiece: (_b, i) => pieces.push(i) });
    loud = 0.001; // a pause too early: no cut
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MIN_MS - 1000); });
    expect(pieces).toEqual([]);
    loud = 0.2;
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    loud = 0.001; // a pause after 8 s: cut there
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(pieces).toEqual([0]);
    loud = 0.2; // talking on and on: cut at the longest
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS); });
    expect(pieces).toEqual([0, 1]);
    rec.stop();
    expect(pieces).toEqual([0, 1, 2]); // the last piece, at stop
    expect(started).toEqual([0, 1, 2]);
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS * 2); });
    expect(pieces).toEqual([0, 1, 2]); // stopped: no more
  });

  it("lets pieces grow while earlier ones wait to be read, so a slow server keeps up", async () => {
    let busy = true;
    const pieces: number[] = [];
    const rec = recordPieces({} as MediaStream, { level: () => 0.2, busy: () => busy, onPiece: (_b, i) => pieces.push(i) });
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 500); });
    expect(pieces).toEqual([]); // still reading the last: no 15-second cut
    await act(async () => { await vi.advanceTimersByTimeAsync(BUSY_MAX_MS - PIECE_MAX_MS); });
    expect(pieces).toEqual([0]); // at most 28 seconds
    busy = false; // caught up: short pieces again
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); });
    expect(pieces).toEqual([0, 1]);
    rec.stop();
  });

  it("writes the words into the box while still speaking, in order, then tidies the whole once", async () => {
    const said: Record<string, string> = { dic_1: "notice is one month", dic_2: "expecting fifteen percent" };
    let made = 0;
    let firstReady = false; // the first piece is read only after the second
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      made += 1;
      return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(made)}`, status: "reading" }), { status: 202 }));
    });
    vi.spyOn(api, "GET").mockImplementation(((_p: string, init: { params: { path: { dictationId: string } } }) => {
      const id = init.params.path.dictationId;
      const ready = id !== "dic_1" || firstReady;
      return Promise.resolve(ok({ id, status: ready ? "done" : "reading", text: ready ? said[id] : null }));
    }) as never);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    const dictated = vi.fn();
    function Notes() {
      const [v, setV] = useState("RFL: growth.");
      return <DictationTextarea aria-label="Notes" value={v} onValue={setV} dictate what="the notes" onDictated={dictated} />;
    }
    renderWithClient(<Notes />);
    const box = () => screen.getByLabelText<HTMLTextAreaElement>("Notes");
    const heard = vi.fn(); // the page holds words come in, as typing (typedHold)
    document.addEventListener(TYPED_EVENT, heard);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the notes" });

    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); }); // the first piece goes
    firstReady = true;
    await waitFor(() => { expect(box().value).toBe("RFL: growth. notice is one month"); }, { timeout: 4000 });
    await waitFor(() => { expect(heard).toHaveBeenCalled(); });
    expect((heard.mock.calls[0]?.[0] as Event | undefined)?.target).toBe(box());
    document.removeEventListener(TYPED_EVENT, heard);
    expect(screen.getByRole("button", { name: "Stop and write it in the notes" })).toBeTruthy(); // still speaking
    expect(dictated).not.toHaveBeenCalled(); // not tidied piece by piece

    fireEvent.click(screen.getByRole("button", { name: "Stop and write it in the notes" }));
    await waitFor(() => { expect(box().value).toBe("RFL: growth. notice is one month expecting fifteen percent"); }, { timeout: 4000 });
    await waitFor(() => { expect(dictated).toHaveBeenCalledTimes(1); });
    expect(dictated).toHaveBeenCalledWith("RFL: growth. notice is one month expecting fifteen percent", { from: 13, to: 58 });
    expect(made).toBe(2);
  });

  it("takes a pause with nothing said as no words, and says so only when nothing at all was said", async () => {
    const silent = { status: "failed", text: null, error: "Nothing was heard: check the microphone and speak again.", silent: true };
    let made = 0;
    let said: Record<string, string | null> = { dic_1: null, dic_2: "expecting fifteen percent" };
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      made += 1;
      return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(made)}`, status: "reading" }), { status: 202 }));
    });
    vi.spyOn(api, "GET").mockImplementation(((_p: string, init: { params: { path: { dictationId: string } } }) => {
      const id = init.params.path.dictationId;
      const text = said[id] ?? null;
      return Promise.resolve(ok(text === null ? { id, ...silent } : { id, status: "done", text, silent: false }));
    }) as never);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    function Notes() {
      const [v, setV] = useState("RFL: growth.");
      return <DictationTextarea aria-label="Notes" value={v} onValue={setV} dictate what="the notes" />;
    }
    const speak = async (pieces: number) => {
      fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
      await screen.findByRole("button", { name: "Stop and write it in the notes" });
      for (let i = 1; i < pieces; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); });
      fireEvent.click(screen.getByRole("button", { name: "Stop and write it in the notes" }));
      await screen.findByRole("button", { name: "Speak the notes" }, { timeout: 4000 });
    };
    renderWithClient(<Notes />);
    await speak(2); // a pause, then words
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("RFL: growth. expecting fifteen percent"); });
    expect(screen.queryByRole("alert"), "a pause is not an error").toBeNull();

    said = { dic_3: null, dic_4: null };
    await speak(2); // nothing said at all
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing was heard");
  });

  it("finishes when the sound ends by itself (the microphone taken away), and makes no more pieces", async () => {
    const pieces: number[] = [];
    const ended = vi.fn();
    recordPieces({} as MediaStream, { level: null, onPiece: (_b, i) => pieces.push(i), onEnded: ended });
    act(() => { recorders[0]?.stop(); }); // stopped by the browser, not here
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS * 2); });
    expect(pieces).toEqual([0]); // its words still go
    expect(ended).toHaveBeenCalledTimes(1);
    expect(recorders).toHaveLength(1); // no recorder started on the ended sound
  });

  it("writes in what was said and stops recording when the microphone is taken away", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dic_1", status: "done", text: "notice is one month" }));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    const dictated = vi.fn();
    function Notes() {
      const [v, setV] = useState("");
      return <DictationTextarea aria-label="Notes" value={v} onValue={setV} dictate what="the notes" onDictated={dictated} />;
    }
    renderWithClient(<Notes />);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the notes" });
    act(() => { recorders[0]?.stop(); }); // the browser took the microphone away
    await waitFor(() => { expect(dictated).toHaveBeenCalledWith("notice is one month", { from: 0, to: 19 }); }, { timeout: 4000 });
    expect(await screen.findByRole("button", { name: "Speak the notes" })).toBeTruthy(); // not stuck recording
    expect(recorders).toHaveLength(1);
  });

  it("keeps writing after the words said when text is typed before them meanwhile", async () => {
    const said: Record<string, string> = { dic_1: "notice is one month", dic_2: "salary is negotiable" };
    let made = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      made += 1;
      return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(made)}`, status: "reading" }), { status: 202 }));
    });
    vi.spyOn(api, "GET").mockImplementation(((_p: string, init: { params: { path: { dictationId: string } } }) =>
      Promise.resolve(ok({ id: init.params.path.dictationId, status: "done", text: said[init.params.path.dictationId] }))) as never);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    const dictated = vi.fn();
    function Notes() {
      const [v, setV] = useState("");
      return <DictationTextarea aria-label="Notes" value={v} onValue={setV} dictate what="the notes" onDictated={dictated} />;
    }
    renderWithClient(<Notes />);
    const box = () => screen.getByLabelText<HTMLTextAreaElement>("Notes");
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the notes" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); });
    await waitFor(() => { expect(box().value).toBe("notice is one month"); }, { timeout: 4000 });
    fireEvent.change(box(), { target: { value: "RFL: growth. notice is one month" } }); // typed before the words
    fireEvent.click(screen.getByRole("button", { name: "Stop and write it in the notes" }));
    await waitFor(() => { expect(dictated).toHaveBeenCalledTimes(1); }, { timeout: 4000 });
    expect(box().value).toBe("RFL: growth. notice is one month salary is negotiable");
    expect(dictated).toHaveBeenCalledWith("RFL: growth. notice is one month salary is negotiable", { from: 13, to: 53 }); // only the words said
  });

  it("leaves the cursor where the person types while the words come in (another box, or elsewhere in this one)", async () => {
    const said: Record<string, string> = { dic_1: "notice is one month", dic_2: "salary is negotiable" };
    let made = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      made += 1;
      return Promise.resolve(new Response(JSON.stringify({ id: `dic_${String(made)}`, status: "reading" }), { status: 202 }));
    });
    vi.spyOn(api, "GET").mockImplementation(((_p: string, init: { params: { path: { dictationId: string } } }) =>
      Promise.resolve(ok({ id: init.params.path.dictationId, status: "done", text: said[init.params.path.dictationId] }))) as never);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    function Call() {
      const [v, setV] = useState("RFL: growth.");
      return <>
        <DictationTextarea aria-label="Call notes" value={v} onValue={setV} dictate what="the notes" />
        <input aria-label="Expected salary" />
      </>;
    }
    renderWithClient(<Call />);
    const notes = () => screen.getByLabelText<HTMLTextAreaElement>("Call notes");
    const salary = screen.getByLabelText<HTMLInputElement>("Expected salary");
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the notes" });
    salary.focus(); // typing the salary while the call is heard
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); });
    await waitFor(() => { expect(notes().value).toBe("RFL: growth. notice is one month"); }, { timeout: 4000 });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); }); // a frame later, when the cursor used to be moved
    expect(document.activeElement, "the words went in, the cursor stayed in the salary").toBe(salary);

    // Now typing in the notes, before the words heard: the cursor keeps its place in the text.
    notes().focus();
    notes().setSelectionRange(4, 4); // just after "RFL:"
    await act(async () => { await vi.advanceTimersByTimeAsync(PIECE_MAX_MS + 200); });
    await waitFor(() => { expect(notes().value).toBe("RFL: growth. notice is one month salary is negotiable"); }, { timeout: 4000 });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect([notes().selectionStart, notes().selectionEnd]).toEqual([4, 4]);
  });
});

