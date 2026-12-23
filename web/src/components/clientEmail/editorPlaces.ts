// Places in the message something is put in at when the cursor alone does not say.

/** The message's top-level element holding the cursor, if it is in the message. */
export function blockAt(box: HTMLElement, range: Range | null): Element | null {
  let node: Node | null = range?.startContainer ?? null;
  while (node && node.parentNode !== box) node = node.parentNode;
  return node instanceof Element ? node : null;
}

/** Where the person's own words end: their signature, or the message quoted below them. */
export function ownPartEnd(box: HTMLElement): Element | undefined {
  return [...box.children].find((n) => n.matches("[data-signature], hr, blockquote") || n.querySelector(":scope > hr"));
}
