import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callSideSilent, SILENCE_AFTER_MS, silentCallSide, useSilenceWatch } from "./callSilence";

const levels = { call: 0, me: 0 };
vi.mock("./pieces", () => ({
  // The first stream listened to is the call's side, the second the microphone.
  loudness: vi.fn(() => {
    const which = (loudnessCalls += 1) % 2 === 1 ? "call" : "me";
    return () => levels[which];
  }),
}));
let loudnessCalls = 0;

class FakeStream { getAudioTracks() { return []; } }

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MediaStream", FakeStream);
  [levels.call, levels.me, loudnessCalls] = [0, 0, 0];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function watch(device: string | null) {
  let error: string | null = null;
  const setError = vi.fn((v: string | null | ((e: string | null) => string | null)) => { error = typeof v === "function" ? v(error) : v; });
  const { result } = renderHook(() => useSilenceWatch(setError, () => true));
  act(() => { result.current({} as AudioContext, new FakeStream() as unknown as MediaStream, new FakeStream() as unknown as MediaStream, device); });
  return { error: () => error };
}

describe("the other side of a call recorded silent (1.173.2)", () => {
  it("is said once the recruiter has talked a while and the call's side stayed silent, naming the device", () => {
    const w = watch("CABLE Output (VB-Audio Virtual Cable)");
    levels.me = 0.1; // the recruiter talking
    act(() => { vi.advanceTimersByTime(SILENCE_AFTER_MS - 1000); });
    expect(w.error(), "not before they have had time to speak").toBeNull();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(w.error()).toContain("no sound is coming from CABLE Output (VB-Audio Virtual Cable)");
    levels.call = 0.05; // the other side heard now
    act(() => { vi.advanceTimersByTime(600); });
    expect(w.error(), "taken back once the other side is heard").toBeNull();
  });

  it("says nothing while the call's side is heard, or while nobody talks", () => {
    const heard = watch(null);
    [levels.me, levels.call] = [0.1, 0.04];
    act(() => { vi.advanceTimersByTime(SILENCE_AFTER_MS * 2); });
    expect(heard.error()).toBeNull();
    const quiet = watch(null);
    [levels.me, levels.call] = [0, 0]; // waiting for the call to be picked up
    act(() => { vi.advanceTimersByTime(SILENCE_AFTER_MS * 2); });
    expect(quiet.error()).toBeNull();
  });

  it("tells how to share a tab or screen with its sound when no device is used", () => {
    expect(silentCallSide(null)).toContain("Also share tab audio");
    expect(callSideSilent({ callLoudest: 0.001, talkedLooks: 10, elapsedMs: SILENCE_AFTER_MS })).toBe(true);
    expect(callSideSilent({ callLoudest: 0.01, talkedLooks: 10, elapsedMs: SILENCE_AFTER_MS })).toBe(false);
  });
});
