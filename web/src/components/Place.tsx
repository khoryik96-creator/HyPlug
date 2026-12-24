import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Where a part shows one of its buttons: an element of the page around it, null while that is not there yet; without one it stays with the part. */
export type Place = HTMLElement | null | undefined;

export function InPlace({ at, children }: { at?: Place; children: ReactNode }) {
  if (at === undefined) return children;
  return at && createPortal(children, at);
}

/** An empty place as big as an icon button: the icons beside it stay where they are while this one loads or its form is open. */
export const IconPlace = () => <span className="icon-place" aria-hidden="true" />;
