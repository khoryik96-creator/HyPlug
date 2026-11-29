// Recording a call, both sides: how to share the call's sound and the Start
// button (before), the red bar with End and sort (during), and the whole call
// kept as a sensitive note beside the sorted boxes (after).
import { useEffect, useState } from "react";

import { LockIcon, RecordIcon, StopIcon, WaveIcon } from "../ActionIcons";
import type { CallRecordingState } from "./useCallRecording";

/** How long the last minutes may take before Stop waiting is offered (a minute is read in under one, usually). */
export const STOP_WAITING_AFTER_MS = 30 * 1000;

/** A recorded call, kept whole (as a sensitive note) when keep is on. */
export type KeptCall = { text: string; seconds: number; keep: boolean };

export const clock = (s: number) => `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
export const minutesOf = (seconds: number) => Math.max(1, Math.round(seconds / 60));

export function RecordCallPanel({ onStart, starting }: { onStart: () => void; starting: boolean }) {
  return (
    <div className="record-call">
      <p className="record-call-title"><WaveIcon /> <strong>Record the call (both sides)</strong></p>
      <p className="small">For calls on this computer (in Chrome or Edge): WhatsApp, Teams, Zoom or Google Meet. When you start, pick what to share:</p>
      <ul className="small">
        <li>Google Meet, or any call in a browser tab: <b>that tab</b>, with <b>Also share tab audio</b></li>
        <li>WhatsApp, Teams or Zoom apps (Windows): <b>Entire screen</b>, with <b>Share system audio</b></li>
      </ul>
      <button type="button" className="primary record-call-start" disabled={starting} onClick={onStart}>
        <RecordIcon /> {starting ? "Starting…" : "Start recording"}
      </button>
      <span className="muted small">Read on our own server; the sound is deleted once written.</span>
    </div>
  );
}

export function RecordingBar({ state, seconds, waiting, lost, onEnd, onStopWaiting }: {
  state: CallRecordingState; seconds: number; waiting: number; lost: number; onEnd: () => void; onStopWaiting: () => void;
}) {
  const finishing = state === "finishing";
  const [slow, setSlow] = useState(false); // the last minutes are taking long: offer to stop waiting
  useEffect(() => {
    if (!finishing) return undefined;
    const t = setTimeout(() => { setSlow(true); }, STOP_WAITING_AFTER_MS);
    return () => { clearTimeout(t); };
  }, [finishing]);
  return (
    <div className="recording-bar" role="status">
      <span className="recording-dot" aria-hidden="true" />
      <span className="recording-what">
        <strong>{finishing ? "Writing in the last minute…" : `Recording both sides · ${clock(seconds)}`}</strong>
        <span className="small">
          {finishing ? "Then it is sorted into the boxes below." : "Your mic + the shared call · written in every minute"}
          {waiting > 1 && !finishing ? ` · ${String(waiting)} minutes waiting to be written` : ""}
          {lost > 0 ? ` · ${String(lost)} minute${lost === 1 ? "" : "s"} could not be written` : ""}
        </span>
      </span>
      {!finishing && <button type="button" className="recording-end" onClick={onEnd}><StopIcon /> End and sort</button>}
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
      <summary>
        <LockIcon /> Full call · {minutesOf(call.seconds)} min <span className="muted small">sensitive note</span>
      </summary>
      <p className="kept-call-text">{call.text}</p>
      {canKeep ? (
        <>
          <label className="row">
            <input type="checkbox" checked={call.keep} onChange={(e) => { onCall({ ...call, keep: e.target.checked }); }} />
            {" "}Keep the full call with this note
          </label>
          <p className="muted small">Saved as a sensitive note: only roles that see sensitive notes and salaries can open it. It is not sent to the AI again.</p>
        </>
      ) : <p className="muted small">Not kept: your role cannot save sensitive notes with salaries in them. The sorted boxes are saved.</p>}
    </details>
  );
}
