import { type ReactNode, useEffect, useRef } from "react";

import "./call-save-top.css";
import { STOP_WAITING_AFTER_MS, useElapsed } from "./dictation/RecordCall";

/** Brings what must be read into view, wherever on the page Save was pressed. */
export function bringIntoView(el: HTMLElement | null) {
  if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
}

/**
 * Where a call's save error is shown, at the end of the form: brought into
 * view when a save fails, so one pressed at the top is not left looking as
 * if nothing happened.
 */
export function useSaveErrorInView(error: unknown) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) bringIntoView(at.current); }, [error]);
  return at;
}

/**
 * The call's Save at its top too (1.222.0), beside where the recording is
 * stopped, so it is saved without scrolling down to the button at the end.
 * It submits the same form as that one, so it does just what that one does:
 * still recording, it ends the recording and the call saves by itself. Named
 * only "Save" so the button at the end keeps its own full name; both say what
 * goes on once pressed ("Saving…").
 */
export function CallSaveTop({ label, tip = null, disabled, doing = null, children }: {
  /** The full name of the button at the end ("Save the call"), shown as a tip. */
  label: string; disabled: boolean;
  /** What it does now beyond that, as the tip instead ("Ends the recording and saves the call"). */
  tip?: string | null;
  /** What goes on instead, while it is off for that ("Saving…"). */
  doing?: string | null;
  /** The form's title, on the left (the screening call's). */
  children?: ReactNode;
}) {
  return (
    <div className="full call-save-top">
      {children}
      <button type="submit" className="call-save-top-end" title={tip ?? label} disabled={disabled}>{doing ?? "Save"}</button>
    </div>
  );
}

/**
 * Beside the button at the end: what Save waits for, or does. The call's last
 * words taking long to read, it says what the red bar says at the top, out of
 * sight from here: other pages may be opened, or the waiting stopped there.
 */
export function SaveWaits({ says, pressed, reading }: {
  says: string | null;
  /** Save was pressed: told as it changes. */
  pressed: boolean;
  /** Save was pressed and the call's last words are being read. */
  reading: boolean;
}) {
  const slow = useElapsed(reading) * 1000 >= STOP_WAITING_AFTER_MS;
  if (!says) return null;
  return (
    <span className="muted small" role={pressed ? "status" : undefined}>
      {says}
      {slow && (
        <> You can open other pages of HyPlug meanwhile, or <button type="button" className="link"
          onClick={(e) => { bringIntoView(e.currentTarget.form?.querySelector<HTMLElement>(".recording-bar") ?? null); }}>stop waiting at the top</button>.</>
      )}
    </span>
  );
}
