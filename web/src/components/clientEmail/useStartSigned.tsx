// The person's signature in an email written in HyPlug (to a candidate, a
// contact or a client), as Outlook adds it: a new message starts with it,
// a template or the AI's version keeps it below, and "Insert signature"
// (under More formatting) puts it back if it was deleted (1.140.3).
import { useEffect, useRef } from "react";

import { useSignature } from "../calendar/ComposeBody";
import { hasSignature, withSignature } from "../outlook/outlookSignature";

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body><div>${html}</div></body>`, "text/html").body.firstElementChild as HTMLElement;
}
const isSignature = (n: Node) => n instanceof Element && (n.matches("[data-signature]") || n.querySelector("[data-signature]") !== null);

/**
 * What the person wrote: the message without their signature. These emails
 * quote no earlier one, so an indented paragraph or a rule is theirs too
 * (Outlook's ownPart would take it for a quoted email).
 */
export function unsigned(html: string): string {
  const root = parse(html);
  root.querySelectorAll("[data-signature]").forEach((s) => { s.remove(); });
  return root.innerHTML.trim();
}

/** The message with what the person wrote replaced by own (the AI's version), the signature kept below. */
export function withUnsigned(html: string, own: string): string {
  const root = parse(html);
  for (const node of Array.from(root.childNodes)) if (!isSignature(node)) node.remove();
  root.prepend(...Array.from(parse(own).childNodes));
  return root.innerHTML;
}

/** put changes the message (from what it is now) and shows the change in the editor. */
export function useStartSigned(put: (change: (html: string) => string) => void) {
  const signature = useSignature();
  const signed = useRef(false);
  /** The message with the signature below it (once: never a second one). */
  const sign = (html: string) => (signature ? withSignature(html, signature) : html);
  useEffect(() => {
    if (signed.current || !signature) return;
    signed.current = true; // added once, when it has loaded: taken out by the person, it stays out
    put((html) => (hasSignature(html) ? html : withSignature(html, signature)));
    // put is a fresh function each render; only the signature arriving matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  const tool = (
    <button type="button" className="tool" disabled={!signature} title={signature ? undefined : "Write your signature in Settings > Your account"}
      onClick={() => { put(sign); }}>Insert signature</button>
  );
  return { sign, tool };
}
