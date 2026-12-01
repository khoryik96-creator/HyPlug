// A call recorded with the LinkedIn companion's shortcuts (companion 1.9.0):
// Ctrl+Shift+8 on the call's tab (WhatsApp Web) hands this page that tab's
// sound, with no share window; Ctrl+Shift+9 (the WhatsApp app) opens
// Chrome's share window here for the screen's sound. Either again ends the
// call. The call goes to the call screen open on this page (the one opened
// last), as Record call there would.
import { useEffect, useState } from "react";

import { answerCompanion, type CompanionAsk, companionAtLeast, companionCall, useCompanion } from "../../companion";
import type { CallRecordingState } from "./useCallRecording";

/** The companion with the shortcuts. */
export const SHORTCUT_COMPANION = "1.9.0";

/** Where a call's sound comes from when a shortcut started it: a tab, or the screen (with its sound or not). */
export interface CallSource { kind: "tab" | "screen"; streamId: string; audio: boolean }

export const OPEN_A_CALL = "Open the candidate's notes or call in HyPlug first.";
export const CLICK_FIRST = "Click once in HyPlug's tab, then press the shortcut again (Chrome lets a page play sound only after a click).";
export const MIC_FIRST = "Allow the microphone in HyPlug first: click Record call there once.";
/** The shortcut pressed again while the call was starting: ended as asked, nothing recorded. */
export const ENDED_STARTING = "The call was ended before it started: nothing was recorded.";

interface Recorder {
  order: number;
  visible: () => boolean; // on the page in front (not a kept page)
  offered: () => boolean; // Record call would be offered here now
  state: () => CallRecordingState;
  start: (source: CallSource) => Promise<string | null>; // the reason it did not start, or null
  end: () => void;
}

const recorders = new Set<Recorder>();
let made = 0;

const live = () => [...recorders].filter((r) => r.state() === "recording" || r.state() === "starting");
/** The call screen a shortcut records into: in front, offering Record call, opened last. */
const pick = () => [...recorders].filter((r) => r.visible() && r.offered() && r.state() === "idle").sort((a, b) => b.order - a.order)[0];

async function micAllowed(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state === "granted";
  } catch {
    return true; // cannot tell: the microphone is asked for as usual
  }
}

/** The page's answer to the companion (see the companion's callshortcuts.js). */
export async function answerShortcut(ask: CompanionAsk): Promise<object | null> {
  if (ask.step === "stop") {
    for (const r of live()) r.end();
    return { stopped: true };
  }
  if (live().length > 0) return ask.step === "ask" ? { recording: true } : { error: "A call is being recorded already." };
  const r = pick();
  if (!r) return ask.step === "ask" ? { why: OPEN_A_CALL } : { error: OPEN_A_CALL };
  if (ask.step === "ask") {
    if ("userActivation" in navigator && !navigator.userActivation.hasBeenActive) return { why: CLICK_FIRST };
    // On the call's tab, a microphone prompt here would go unseen.
    if (ask.kind === "tab" && !(await micAllowed())) return { why: MIC_FIRST };
    return { ready: true };
  }
  if ((ask.kind !== "tab" && ask.kind !== "screen") || typeof ask.streamId !== "string" || !ask.streamId) return { error: "The companion sent no sound." };
  const why = await r.start({ kind: ask.kind, streamId: ask.streamId, audio: ask.audio === true });
  if (why === ENDED_STARTING) return { cancelled: true }; // as asked: no failure to show
  return why ? { error: why } : { started: true };
}

/** A call screen that a shortcut may record into, while it is open. */
export function registerRecorder(r: Omit<Recorder, "order">): () => void {
  const entry = { ...r, order: ++made };
  recorders.add(entry);
  return () => { recorders.delete(entry); };
}

/**
 * Answers the companion's shortcuts while signed in (App), call screen open
 * or not: with none open, it says to open one. Returns the way to stop.
 */
export function answerCallShortcuts(): () => void {
  return answerCompanion(answerShortcut);
}

/** The shortcuts set in this browser ({tab, screen}), or null without a companion that has them. */
export function useCallShortcutKeys(): { tab: string; screen: string } | null {
  const companion = useCompanion();
  const has = companion.ready === true && companionAtLeast(companion.version, SHORTCUT_COMPANION);
  const [keys, setKeys] = useState<{ tab: string; screen: string } | null>(null);
  useEffect(() => {
    if (!has) return undefined;
    let on = true;
    companionCall<{ tab?: string; screen?: string }>("callShortcuts", {}, 5000).then(
      (k) => { if (on) setKeys({ tab: k.tab ?? "", screen: k.screen ?? "" }); },
      () => undefined,
    );
    return () => { on = false; };
  }, [has]);
  return has ? keys : null;
}

/** Tells the companion the call its shortcut asked for is being recorded (its icon says REC), as soon as it is. */
export function tellCallStarted() {
  void companionCall("callStarted", {}, 5000).catch(() => undefined);
}

/** Tells the companion the call its shortcut started has ended (its icon stops saying REC). */
export function tellCallEnded() {
  void companionCall("callEnded", {}, 5000).catch(() => undefined);
}
