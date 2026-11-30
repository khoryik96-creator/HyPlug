// What was said aloud in an email, and where it goes: the words go in at the
// cursor marked (so the tidied email can take their place, or the words
// stay as said), then are sent to the AI one sentence a line.
import { escapeHtml } from "../clientEmail/richText";

const ATTR = "data-spoken";

/** The words said, marked to be found again. */
export const markSpoken = (text: string, id: string) => `<span ${ATTR}="${id}">${escapeHtml(text.trim())}</span>`;

/** One sentence a line (a speech reader writes it as one): a line taken out keeps the rest. */
export const sentences = (text: string) => text.trim().replace(/\s+/g, " ").replace(/([.!?])\s+(?=\S)/g, "$1\n");

function parse(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

/** Where the message being written ends: the signature, or the email quoted below it (a reply). */
const boundary = (root: HTMLElement) =>
  [...root.children].find((n) => n.matches("[data-signature], hr, blockquote") || n.querySelector(":scope > hr")) ?? null;

/** The message being written: without the signature or the email quoted below it. */
function ownPart(root: HTMLElement): HTMLElement {
  const end = boundary(root);
  if (end) [end, ...[...root.children].slice([...root.children].indexOf(end) + 1)].forEach((n) => { n.remove(); });
  return root;
}

/** Whether a block holds nothing but the words said (no other text, image or banner). */
function onlyWords(block: HTMLElement, node: HTMLElement): boolean {
  if (block === node) return true;
  const rest = block.cloneNode(true) as HTMLElement;
  rest.querySelector(`[${ATTR}="${CSS.escape(node.getAttribute(ATTR) ?? "")}"]`)?.remove();
  rest.querySelectorAll("br").forEach((br) => { br.remove(); });
  return !rest.textContent.trim() && rest.querySelector("*:not(p, div, span)") === null;
}

/** Whether the message says nothing yet (a signature and a quoted email aside): what is said is the whole email. */
export const nothingWritten = (html: string) => !ownPart(parse(html)).textContent.replace(/\u00a0/g, " ").trim();

/** Whether the message ends with the sender's signature (the AI then adds no sign-off). */
export const hasSignature = (html: string) => parse(html).querySelector("[data-signature]") !== null;

const marked = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[${ATTR}="${CSS.escape(id)}"]`);

/** Whether the marked words are still in the message. */
export const hasSpoken = (html: string, id: string) => marked(parse(html), id) !== null;

/** The message with the words as said (unmarked). */
export function unmarkSpoken(html: string, id: string): string {
  const root = parse(html);
  const node = marked(root, id);
  node?.replaceWith(document.createTextNode(node.textContent));
  return root.innerHTML;
}

/**
 * The message with the tidied text (paragraphs of HTML) where the words
 * were: as its own paragraphs for a whole email, else run into the
 * paragraph being written, a blank line between.
 */
export function putTidied(html: string, id: string, tidied: string, whole: boolean): string {
  const root = parse(html);
  const node = marked(root, id);
  if (!node) return html;
  const paragraphs = parse(tidied);
  let block: HTMLElement = node;
  while (block.parentElement && block.parentElement !== root) block = block.parentElement;
  const end = boundary(root);
  const below = end !== null && (block === end || (end.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  // A whole email takes its paragraph's place, unless that holds more (a
  // banner, the signature): then it goes in before it, the rest kept. Said
  // into the signature or below it (the quoted email), it goes above them.
  if (whole && !below && onlyWords(block, node)) {
    block.replaceWith(...paragraphs.childNodes);
  } else if (whole) {
    // Said after the rest of its paragraph (a banner): the email goes below it; else above.
    const after = document.createRange();
    after.setStartAfter(node);
    after.setEnd(block, block.childNodes.length);
    const last = !after.toString().trim() && !after.cloneContents().querySelector("img");
    const emptied = block !== node && onlyWords(block, node);
    node.remove();
    if (emptied) block.remove();
    if (below) end.before(...paragraphs.childNodes);
    else if (last) block.after(...paragraphs.childNodes);
    else block.before(...paragraphs.childNodes);
  } else {
    const inline = [...paragraphs.children].map((p) => p.innerHTML).join("<br><br>");
    node.replaceWith(...parse(inline || tidied).childNodes);
  }
  return root.innerHTML;
}
