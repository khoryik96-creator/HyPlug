import { type ReactNode, useEffect, useRef } from "react";

import "./call-save-top.css";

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
