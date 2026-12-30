import type { SyntheticEvent } from "react";

/**
 * Whether a dialog's cancel is its own (Escape pressed in it), for its close
 * to be run; the browser's own closing is held back then. React passes up the
 * cancels from within it too: Cancel in a file input's picker, and Escape in
 * a dialog opened above it. Those leave it open.
 */
export function ownCancel(event: SyntheticEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  event.preventDefault();
  return true;
}
