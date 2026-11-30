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

/** The message being written: without the signature or the email quoted below it (a reply). */
function ownPart(root: HTMLElement): HTMLElement {
  const below = [...root.children].findIndex((n) => n.matches("[data-signature], hr, blockquote") || n.querySelector(":scope > hr"));
  if (below >= 0) [...root.children].slice(below).forEach((n) => { n.remove(); });
  return root;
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
  // A whole email takes its paragraph's place, unless that holds more (the
  // cursor was in the signature): then it goes in before it, the rest kept.
  if (whole && block.textContent.trim() === node.textContent.trim()) {
    block.replaceWith(...paragraphs.childNodes);
  } else if (whole) {
    node.remove();
    block.before(...paragraphs.childNodes);
  } else {
    const inline = [...paragraphs.children].map((p) => p.innerHTML).join("<br><br>");
    node.replaceWith(...parse(inline || tidied).childNodes);
  }
  return root.innerHTML;
}
