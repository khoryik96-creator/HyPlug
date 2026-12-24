// Recording a call, both sides: the Record call button, with how to share the
// call's sound behind (i) (before), the red bar with End (during), and the
// whole call kept as a sensitive note beside the sorted boxes (after).
import { useEffect, useId, useRef, useState } from "react";

import { InfoIcon, LockIcon, RecordIcon, StopIcon } from "../ActionIcons";
import { useCallShortcutKeys } from "./callShortcuts";
import { CallSoundLink, CallSoundPanel, useCallSoundChoice } from "./CallSoundSetup";
import type { CallRecordingState } from "./useCallRecording";

/** How long the last minutes may take before Stop waiting is offered (a minute is read in under one, usually). */
export const STOP_WAITING_AFTER_MS = 30 * 1000;

/** A recorded call, kept whole (as a sensitive note) when keep is on. */
export type KeptCall = { text: string; seconds: number; keep: boolean };
/** A recorded call's words in the call notes that are sorted before the call is saved: being recorded, or
 *  ended and waiting for Sort (kept in a draft through a reload, 1.145.0). */
export type CallWaits = { seconds: number; words: string };

export const clock = (s: number) => `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
export const minutesOf = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** After this long reading a call once it ended, that other pages may be opened is said. */
const MEANWHILE_AFTER_S = 10;
/** While recording, how far behind the words are is said from here on. */
const BEHIND_FROM_S = 60;

/** How much of a call is left to read ("About 2 minutes of the call"), from its seconds. */
export function leftOfCall(seconds: number): string {
  if (seconds < 45) return "Less than a minute of the call";
  const minutes = Math.round(seconds / 60);
  return `About ${String(minutes)} ${minutes === 1 ? "minute" : "minutes"} of the call`;
}

/** Seconds since on became true (0 while off): how long a step is taking, said beside it. */
export function useElapsed(on: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const started = Date.now();
    const tick = setInterval(() => { setSeconds(Math.floor((Date.now() - started) / 1000)); }, 1000);
    return () => { clearInterval(tick); setSeconds(0); };
  }, [on]);
  return seconds;
}

/** "Stereo Mix (Realtek(R) Audio)" said as "Stereo Mix": the whole name is in the tip. */
const shortName = (label: string) => label.split(" (")[0] || "the Call sound device";

/**
 * Record call (the share window, every time: the call's tab and its sound), (i) for how to share it, and,
 * when a Call sound device is chosen on this computer, "or with Stereo Mix": that device instead, for this call.
 */
export function RecordCallButton({ onStart, starting }: { onStart: (withCallSound: boolean) => void; starting: boolean }) {
  const [how, setHow] = useState(false);
  const [sound, setSound] = useCallSoundChoice(); // the device for a desktop app's call (1.166.0)
  const [soundOpen, setSoundOpen] = useState(false);
  const keys = useCallShortcutKeys(); // the companion's shortcuts, as set in this browser
  const tip = useId();
  return (
    <>
      <span className="record-call">
        <button type="button" className="record-call-start" disabled={starting} onClick={() => { onStart(false); }}
          title="Records both sides of a call: pick the call’s tab and tick Also share tab audio">
          <RecordIcon /> {starting ? "Starting…" : "Record call"}
        </button>
        <button type="button" className="link record-call-how" aria-label="How to share the call" aria-expanded={how}
          aria-controls={how ? tip : undefined} onClick={() => { setHow(!how); }}><InfoIcon /></button>
        {sound && (
          <button type="button" className="link small record-call-device" disabled={starting} onClick={() => { onStart(true); }}
            title={`Records you and the other person from ${sound.label || "the Call sound device"}, with no share window`}>
            or with {shortName(sound.label)}
          </button>
        )}
        {sound && <span className="muted small" aria-hidden="true">·</span>}
        <CallSoundLink chosen={sound} open={soundOpen} onToggle={() => { setSoundOpen(!soundOpen); }} />
      </span>
      {soundOpen && <CallSoundPanel chosen={sound} onChosen={setSound} />}
      {how && ( // under the whole row
        <span id={tip} className="record-call-tip small">
          Share the call’s <b>tab</b> with <b>Also share tab audio</b>, or for the WhatsApp, Teams or Zoom app
          the <b>Entire screen</b> with <b>Share system audio</b>.
          {keys && (keys.tab || keys.screen) && (
            <span className="record-call-keys">
              {" "}Or with a shortcut{keys.tab && <>: <kbd>{keys.tab}</kbd> on the WhatsApp Web tab</>}
              {keys.screen && <>{keys.tab ? "," : ":"} <kbd>{keys.screen}</kbd> for the WhatsApp app (then Share)</>}.
              {" "}The same key ends the call.
            </span>
          )}
        </span>
      )}
    </>
  );
}

export function RecordingBar({ state, seconds, left, lost, onEnd, onStopWaiting, saveWaits = false, callOut = null }: {
  state: CallRecordingState; seconds: number;
  /** How much of the call is not read into words yet, in seconds. */
  left: number;
  lost: number; onEnd: () => void; onStopWaiting: () => void;
  /** Save pressed while the call is read waits for it, then saves (a call's form, by a role that may keep the call). */
  saveWaits?: boolean;
  /** Save was pressed while recording (1.126.0): brought into view, End lit red and ready to press;
   *  then it saves, or (a whole call that may not be kept) is sorted first. */
  callOut?: "save" | "sort" | null;
}) {
  const endButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!callOut) return;
    const end = endButton.current;
    if (!end) return;
    if (typeof end.scrollIntoView === "function") end.scrollIntoView({ block: "center", behavior: "smooth" });
    end.focus({ preventScroll: true });
  }, [callOut]);
  const finishing = state === "finishing";
  const reading = useElapsed(finishing); // the last minutes being read on the server
  const [slow, setSlow] = useState(false); // the last minutes are taking long: offer to stop waiting
  useEffect(() => {
    if (!finishing) return undefined;
    const t = setTimeout(() => { setSlow(true); }, STOP_WAITING_AFTER_MS);
    return () => { clearTimeout(t); };
  }, [finishing]);
  const notes = [
    finishing ? `${leftOfCall(left)} left to read` : left >= BEHIND_FROM_S && `${leftOfCall(left)} still to be read`,
    lost > 0 && `${String(lost)} ${lost === 1 ? "part" : "parts"} could not be written`,
  ].filter(Boolean);
  return (
    <div className={`recording-bar${finishing ? " reading" : ""}${callOut ? " call-out" : ""}`} role="status">
      <span className="recording-dot" aria-hidden="true" />
      <span className="recording-what">
        <strong>{finishing ? `Reading the call… ${clock(reading)}` : `Recording · ${clock(seconds)}`}</strong>
        {notes.length > 0 && <span className="small">{notes.join(" · ")}</span>}
        {finishing && reading >= MEANWHILE_AFTER_S && (
          <span className="small">
            You can open other pages of HyPlug meanwhile (keep this tab open){saveWaits && !callOut ? ", or press Save: it saves once the call is read" : ""}.
          </span>
        )}
      </span>
      {callOut && !finishing && <span className="recording-call-out">{callOut === "save" ? "End the call to save it" : "End the call, then sort it"}</span>}
      {callOut === "save" && finishing && <span className="recording-call-out">Saves once it is read</span>}
      {!finishing && <button ref={endButton} type="button" className="recording-end"
        title={callOut === "save" ? "End the call: then it is saved, the whole call kept" : "End the call: its words stay in the call notes until you sort them (or press its shortcut again)"}
        onClick={onEnd}><StopIcon /> End</button>}
      {finishing && slow && (
        <button type="button" className="recording-end" onClick={onStopWaiting} title="The minutes not written in yet are left out">
          Stop waiting
        </button>
      )}
    </div>
  );
}

/** The whole call, folded under the sorted boxes, kept with the note unless unticked. */
export function KeptCallBox({ call, onCall, canKeep }: { call: KeptCall; onCall: (c: KeptCall) => void; canKeep: boolean }) {
  return (
    <details className="kept-call full" open>
      <summary title="A sensitive note: only roles that see sensitive notes and salaries can open it">
        <LockIcon /> Full call · {minutesOf(call.seconds)} min
      </summary>
      <p className="kept-call-text">{call.text}</p>
      {canKeep ? (
        <label className="row" title="Saved as a sensitive note: only roles that see sensitive notes and salaries can open it">
          <input type="checkbox" checked={call.keep} onChange={(e) => { onCall({ ...call, keep: e.target.checked }); }} />
          {" "}Keep the full call
        </label>
      ) : <p className="muted small">Not kept: your role cannot save sensitive notes.</p>}
    </details>
  );
}
