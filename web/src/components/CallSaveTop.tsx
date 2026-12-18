import { type ReactNode, useEffect, useRef } from "react";

import "./call-save-top.css";

/**
 * The call's Save at its top too (1.222.0), beside where the recording is
 * stopped, so it is saved without scrolling down to the button at the end.
 * It submits the same form as that one, so it does just what that one does:
 * still recording, the recording bar just below it lights End, and the call
 * is saved once it has ended. Named only "Save" so the button at the end
 * keeps its own full name.
 */
/**
 * Where a call's save error is shown, at the end of the form: brought into
 * view when a save fails, so one pressed at the top is not left looking as
 * if nothing happened.
 */
export function useSaveErrorInView(error: unknown) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = at.current;
    if (error && el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  return at;
}

export function CallSaveTop({ label, disabled, children }: {
  /** The full name of the button at the end ("Save the call"), shown as a tip. */
  label: string; disabled: boolean;
  /** The form's title, on the left (the screening call's). */
  children?: ReactNode;
}) {
  return (
    <div className="full call-save-top">
      {children}
      <button type="submit" className="call-save-top-end" data-tip={label} disabled={disabled}>Save</button>
    </div>
  );
}
