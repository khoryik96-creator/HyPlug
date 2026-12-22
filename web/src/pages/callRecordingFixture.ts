// A recorded call, without a browser's sharing, for the call pages' tests: Start
// hears its words; End finishes it (slow: once its last words are read, when
// the test says done).
import { useEffect, useState } from "react";

export const WORDS = "Keen on the logistics role, can start in March.";
export const recorder = { done: null as (() => void) | null, slow: false };

export function useFakeRecording(onText: (t: string) => void, onDone: (s: number) => void) {
  const [state, setState] = useState<"idle" | "recording" | "finishing">("idle");
  useEffect(() => { recorder.done = () => { setState("idle"); onDone(95); }; });
  return {
    state, error: null, seconds: 0, waiting: 0, lost: 0, clearError: () => undefined, stopWaiting: () => undefined,
    start: () => { setState("recording"); onText(WORDS); return Promise.resolve(); },
    end: () => { if (recorder.slow) setState("finishing"); else recorder.done?.(); },
  };
}
