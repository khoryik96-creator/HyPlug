// A call recorded with the companion's shortcuts: the call screen in front
// answers, records the tab's sound (played back to the recruiter) or the
// screen's with no share window here, and the same shortcut ends it.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";

import * as companion from "../../companion";
import type { CompanionAsk } from "../../companion";
import { events, fakeCallBrowser, mixed, played, browser as callBrowser, Screen, server, sound } from "./callFakes";
import { answerShortcut, CLICK_FIRST, MIC_FIRST, OPEN_A_CALL, registerRecorder } from "./callShortcuts";
import { RecordCallButton } from "./RecordCall";
import { NO_SCREEN_SOUND } from "./useCallRecording";

fakeCallBrowser();
let spy: MockInstance<typeof window.postMessage> | null = null;
afterEach(() => {
  Reflect.deleteProperty(navigator, "userActivation");
  spy = null; // restored with the other mocks
});

let asks = 0;
/** The companion asking this page, as bridge.js passes it on; the page's answer. */
async function ask(a: CompanionAsk): Promise<unknown> {
  const post = posts();
  const id = `ask_${String(++asks)}`;
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { source: "hiringplug-companion", type: "ask", id, ask: a }, source: window, origin: window.location.origin }));
  });
  let answer: unknown;
  await waitFor(() => {
    const sent = post.mock.calls.map(([m]) => m as { type?: string; id?: string; answer?: unknown }).find((m) => m.type === "answer" && m.id === id);
    expect(sent).toBeTruthy();
    answer = sent?.answer;
  });
  return answer;
}
/** What this page posted (one spy per test: restored after it). */
const posts = () => (spy ??= vi.spyOn(window, "postMessage"));
const companionTold = () => posts().mock.calls.map(([m]) => m as { type?: string; action?: string }).filter((m) => m.type === "call").map((m) => m.action);

describe("recording a call with the companion's shortcut", () => {
  it("the WhatsApp Web tab: its sound with no share window, played back to the recruiter, mixed with the microphone", async () => {
    const { mic, getUserMedia } = callBrowser();
    server(["Hello Siti."], false);
    render(<Screen />);
    expect(await ask({ step: "ask", kind: "tab" })).toEqual({ ready: true });
    expect(await ask({ step: "record", kind: "tab", streamId: "tab-stream", audio: true })).toEqual({ started: true });
    expect(await screen.findByText(/Recording ·/)).toBeTruthy();
    expect(events).toContain("tab handed over");
    expect(events).not.toContain("share picked");
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: "tab-stream" } } });
    expect(mic).toHaveBeenCalledTimes(1);
    expect(played).toHaveBeenCalledTimes(1); // the candidate still heard in the earphones
    expect(mixed).toHaveBeenCalledTimes(2); // the call and the microphone, recorded
  });

  it("the same shortcut again ends the call, and the companion is told", async () => {
    callBrowser();
    server(["Hello Siti."], false);
    render(<Screen />);
    await ask({ step: "record", kind: "tab", streamId: "tab-stream", audio: true });
    await screen.findByText(/Recording ·/);
    expect(await ask({ step: "ask", kind: "screen" })).toEqual({ recording: true });
    expect(await ask({ step: "stop" })).toEqual({ stopped: true });
    await waitFor(() => { expect(screen.queryByText(/Recording ·/)).toBeNull(); });
    expect(companionTold()).toContain("callEnded");
  });

  it("the WhatsApp app: the screen's sound shared in Chrome's window, not played back", async () => {
    const { getUserMedia } = callBrowser();
    server(["Hello Siti."], false);
    render(<Screen />);
    expect(await ask({ step: "record", kind: "screen", streamId: "screen-stream", audio: true })).toEqual({ started: true });
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: "screen-stream" } },
      video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: "screen-stream", maxFrameRate: 1 } },
    });
    expect(played).not.toHaveBeenCalled(); // the app plays it already
  });

  it("the screen shared without its sound says to tick Share system audio", async () => {
    callBrowser();
    render(<Screen />);
    expect(await ask({ step: "record", kind: "screen", streamId: "screen-stream", audio: false })).toEqual({ error: NO_SCREEN_SOUND });
    expect(screen.getByRole("alert").textContent).toContain("Share system audio");
  });

  it("before any click on HyPlug, Chrome keeps its sound off: it says to click first, and records nothing", async () => {
    callBrowser();
    render(<Screen />);
    Object.defineProperty(navigator, "userActivation", { configurable: true, value: { hasBeenActive: false } });
    expect(await ask({ step: "ask", kind: "tab" })).toEqual({ why: CLICK_FIRST });
    sound.blocked = true;
    expect(await ask({ step: "record", kind: "tab", streamId: "tab-stream", audio: true })).toEqual({ error: CLICK_FIRST });
    expect(events).not.toContain("tab handed over");
  });

  it("on the call's tab, a microphone not yet allowed is asked for in HyPlug first", async () => {
    callBrowser();
    render(<Screen />);
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: vi.fn().mockResolvedValue({ state: "prompt" }) } });
    expect(await ask({ step: "ask", kind: "tab" })).toEqual({ why: MIC_FIRST });
    expect(await ask({ step: "ask", kind: "screen" })).toEqual({ ready: true }); // HyPlug is in front then: its prompt is seen
  });

  it("with no call screen open, it says to open one", async () => {
    callBrowser();
    render(<p>Candidates</p>);
    const off = registerRecorder({ visible: () => true, offered: () => false, state: () => "idle", start: vi.fn(), end: vi.fn() });
    expect(await ask({ step: "ask", kind: "tab" })).toEqual({ why: OPEN_A_CALL });
    off();
  });
});

describe("which call screen a shortcut records into", () => {
  const recorder = (o: { visible?: boolean; offered?: boolean }) => {
    const start = vi.fn().mockResolvedValue(null);
    const off = registerRecorder({ visible: () => o.visible ?? true, offered: () => o.offered ?? true, state: () => "idle", start, end: vi.fn() });
    return { start, off };
  };

  it("the one in front that offers Record call, opened last", async () => {
    const notes = recorder({});
    const call = recorder({}); // a screening call opened over the candidate's notes
    const hidden = recorder({ visible: false }); // another candidate's page, kept
    const done = recorder({ offered: false }); // a call already sorted there
    await answerShortcut({ step: "record", kind: "tab", streamId: "s", audio: true });
    expect(call.start).toHaveBeenCalledWith({ kind: "tab", streamId: "s", audio: true });
    for (const r of [notes, hidden, done]) expect(r.start).not.toHaveBeenCalled();
    for (const r of [notes, call, hidden, done]) r.off();
  });

  it("no sound handed over: nothing starts", async () => {
    const r = recorder({});
    expect(await answerShortcut({ step: "record", kind: "tab", streamId: "", audio: true })).toEqual({ error: "The companion sent no sound." });
    expect(r.start).not.toHaveBeenCalled();
    r.off();
  });
});

describe("the Record call tip", () => {
  const tip = async () => {
    render(<RecordCallButton onStart={vi.fn()} starting={false} />);
    fireEvent.click(screen.getByRole("button", { name: "How to share the call" }));
    return screen.findByText(/Share the call/);
  };

  it("names the shortcuts as set in this browser, and that the same key ends the call", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.9.0" });
    vi.spyOn(companion, "companionCall").mockResolvedValue({ tab: "Ctrl+Shift+8", screen: "Alt+Shift+W" });
    const shown = await tip();
    await waitFor(() => { expect(shown.textContent).toContain("Alt+Shift+W for the WhatsApp app"); });
    expect(shown.textContent).toContain("Ctrl+Shift+8 on the WhatsApp Web tab");
    expect(shown.textContent).toContain("The same key ends the call.");
  });

  it("says nothing of shortcuts with an older companion", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.8.0" });
    const asked = vi.spyOn(companion, "companionCall");
    expect((await tip()).textContent).not.toContain("shortcut");
    expect(asked).not.toHaveBeenCalled();
  });
});
