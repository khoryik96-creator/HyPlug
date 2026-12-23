// A message being written in Outlook Mail: its own part (above the quoted
// message of a reply or forward, which starts at a rule or a quote), and the
// person's signature, added once, between the two, as Outlook does.

const SIGNATURE = "[data-signature]";
const TEMPLATE = "[data-template]";

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body><div>${html}</div></body>`, "text/html").body.firstElementChild as HTMLElement;
}

/** The node where the quoted message starts (a rule or a quote at the top level), if any. */
function quoteStart(root: HTMLElement): Element | null {
  for (const node of Array.from(root.children)) {
    // A template put in is what is being written, a rule in it too (review of 1.136.0); a signature's rule is its own.
    if (node.matches(TEMPLATE) || node.matches(SIGNATURE)) continue;
    if (node.matches("hr, blockquote") || node.querySelector(":scope > hr")) return node;
  }
  return null;
}

export const hasSignature = (html: string) => html.includes("data-signature");

/** The message with the signature put in: before the quoted message, or at the end; with a line above it to type on. */
export function withSignature(html: string, signature: string): string {
  if (!signature.trim() || hasSignature(html)) return html;
  const root = parse(html);
  const block = root.ownerDocument.createElement("div");
  block.setAttribute("data-signature", "true");
  block.innerHTML = signature;
  // A signature saved inside its own marker is not marked twice.
  const inner = block.querySelector(SIGNATURE);
  if (inner && block.children.length === 1) block.innerHTML = inner.innerHTML;
  const quote = quoteStart(root);
  root.insertBefore(block, quote);
  // Room above it to write in.
  const before = block.previousElementSibling;
  if (!before || before.textContent.trim() !== "" || before.matches(SIGNATURE)) {
    const line = root.ownerDocument.createElement("p");
    line.innerHTML = "<br>";
    root.insertBefore(line, block);
  }
  if (!root.firstChild || root.firstChild === block) root.insertBefore(Object.assign(root.ownerDocument.createElement("p"), { innerHTML: "<br>" }), block);
  return root.innerHTML;
}

/** What the person wrote: above the quoted message, without the signature (for a template). */
export function ownPart(html: string): string {
  const root = parse(html);
  const quote = quoteStart(root);
  if (quote) {
    while (quote.nextSibling) quote.nextSibling.remove();
    quote.remove();
  }
  root.querySelectorAll(SIGNATURE).forEach((s) => { s.remove(); });
  // A template put in is saved as its words, not as the block that marked it (1.133.3).
  root.querySelectorAll(TEMPLATE).forEach((t) => { t.replaceWith(...Array.from(t.childNodes)); });
  return root.innerHTML.trim();
}

/**
 * The message with what the person wrote (above the quoted message, the signature aside) replaced by html
 * (the AI's version of it): the signature and the quoted message stay as they are (review of 1.136.0).
 */
export function withOwnPart(html: string, own: string): string {
  const root = parse(html);
  const quote = quoteStart(root);
  for (const node of Array.from(root.childNodes)) {
    if (node === quote) break;
    if (!(node instanceof Element && (node.matches(SIGNATURE) || node.querySelector(SIGNATURE)))) node.remove();
  }
  root.prepend(...Array.from(parse(own).childNodes));
  return root.innerHTML;
}

/**
 * A template put in at the message's start, in a block marking it as one (1.133.3): picking another
 * puts that one in its place, never one above the other; the quoted message and signature stay.
 */
export function withTemplate(html: string, templateId: string, body: string): string {
  const root = parse(html);
  // Only one in what is being written: a template block in the quoted message (an email written from
  // a template, answered) is the quote's, kept (review of 1.133.3).
  const quote = quoteStart(root);
  root.querySelectorAll(TEMPLATE).forEach((t) => {
    if (!quote || (!quote.contains(t) && (t.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING))) t.remove();
  });
  const block = parse("").ownerDocument.createElement("div");
  block.dataset.template = templateId;
  block.innerHTML = body;
  return atStart(root.innerHTML, block.outerHTML);
}

/** The message with html put at its start (a template in a reply goes above the quoted message). */
export function atStart(html: string, insert: string): string {
  const root = parse(html);
  const first = root.firstElementChild;
  // An empty first line (where the caret starts) is replaced.
  if (first && first.matches("p, div") && first.textContent.trim() === "" && !first.querySelector("img") && !first.matches(SIGNATURE)) first.remove();
  const holder = parse(insert);
  root.prepend(...Array.from(holder.childNodes));
  return root.innerHTML;
}
