// Finds what a tutorial's step names on the page as it is now, the way a
// person (or a screen reader) would: what it is, and the words on it.
import { findSetting } from "../../useSettingsAnchor";
import type { Target, TargetRole } from "./guideTypes";

const SELECTORS: Record<TargetRole, string> = {
  button: "button:not([role='tab']), [role='button'], input[type='submit']",
  link: "a[href]",
  tab: "[role='tab']",
  box: "input:not([type='checkbox']):not([type='radio']), textarea, [contenteditable='true']",
  tick: "input[type='checkbox'], input[type='radio'], [role='radio'], [role='checkbox']",
  list: "select, [role='combobox']",
  fold: "summary",
  setting: "*",
  record: "a[href]",
};

const TALL = 320; // px: of a part of a page as tall as this, its heading is shown, not all of it

const clean = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim();

/** The words in an element, without its pictures' (and, for a label, without the control in it: every choice of a list is text too). */
function wordsIn(el: Element, but = "[aria-hidden='true']"): string {
  if (!el.querySelector(but)) return clean(el.textContent);
  const copy = el.cloneNode(true) as Element;
  for (const e of copy.querySelectorAll(but)) e.remove();
  return clean(copy.textContent);
}

/** What a control is called: its label for screen readers, its <label>, its words, or what an empty box suggests. */
export function nameOf(el: Element): string {
  const said = clean(el.getAttribute("aria-label"));
  if (said) return said;
  const labels = (el as Partial<HTMLInputElement>).labels;
  if (labels?.[0]) return wordsIn(labels[0], "[aria-hidden='true'], select, textarea, button, [contenteditable], [role='listbox']");
  return wordsIn(el) || clean(el.getAttribute("placeholder")) || clean(el.getAttribute("title"));
}

/**
 * The name, or the name and then more that is not another word: "Applied" finds "Applied 3" and "Applied3", never
 * "Applied by". With a star at its end, whatever follows: "Move *" finds "Move Dana Lim on Business Analyst"; with one
 * at its start too, wherever the words are: "*Formatted CV*" finds "Dana.docx Formatted CV · 12 Dec".
 */
export function called(name: string, want: string): boolean {
  const n = name.toLowerCase(), w = want.toLowerCase();
  if (w.startsWith("*")) return n.includes(w.slice(1, -1));
  if (w.endsWith("*")) return n.startsWith(w.slice(0, -1));
  return n === w || (n.startsWith(w) && !/^\s*[\p{L}]/u.test(n.slice(w.length)));
}

/** On screen for the person: drawn, on the page shown (not one kept behind it), and not under a dialog that has the screen. */
export function onScreen(el: Element): boolean {
  if (!el.isConnected || el.closest("[hidden], [inert], .bola-guide, .bola-chat")) return false;
  if (typeof el.checkVisibility === "function" && !el.checkVisibility({ visibilityProperty: true })) return false;
  return el.getClientRects().length > 0;
}

/** The dialog that has the whole screen (nothing under it can be pressed), the topmost if there are several. */
export function topDialog(): HTMLElement | null {
  try { return [...document.querySelectorAll<HTMLElement>("dialog[open]")].filter((d) => d.matches(":modal")).at(-1) ?? null; } catch { return null; }
}

/** Whether what a step opens is open already: pressing it would shut it. */
export const isOpen = (el: HTMLElement) =>
  (el.tagName === "SUMMARY" && el.parentElement instanceof HTMLDetailsElement && el.parentElement.open) || el.getAttribute("aria-expanded") === "true";

/** Whether a press on it sends a form: never Bola's to press. "Add job" opens the form, and in the open form another "Add job" makes the job. */
export const sends = (el: Element) => (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) && el.form !== null && (el.type === "submit" || el.type === "image");

/** What Bola may press: not what sends a form, and not what is greyed out until the page has loaded. */
export const pressable = (el: Element) => onScreen(el) && !sends(el) && !(el instanceof HTMLButtonElement && el.disabled);

/** Whether the page is still coming: its code, or what it shows. */
export const pageLoading = () => [...document.querySelectorAll(".page-loading")].some(onScreen);

/** The element a step names, or null while it is not on the page. */
export function findTarget({ role, name, near }: Target, root: ParentNode = topDialog() ?? document, visible: (el: Element) => boolean = onScreen): HTMLElement | null {
  if (role === "setting") {
    for (const page of root.querySelectorAll(".settings-body")) {
      const part = visible(page) ? findSetting(String(name), page) : null;
      if (part && visible(part)) return part.offsetHeight > TALL ? part.querySelector<HTMLElement>("h2, h3, h4, h5, summary, legend") ?? part : part;
    }
    return null;
  }
  const places = near ? [...root.querySelectorAll(near)] : [root];
  const all = places.flatMap((p) => [...p.querySelectorAll<HTMLElement>(SELECTORS[role])]).filter(visible);
  if (role === "record") { // the first record of a list: its name says which kind, by its address
    const start = String(name);
    return all.find((a) => (a.getAttribute("href") ?? "").startsWith(start) && !a.closest(".open-tabs, .topbar")) ?? null;
  }
  for (const want of typeof name === "string" ? [name] : name) {
    const exact = all.find((el) => nameOf(el).toLowerCase() === want.toLowerCase());
    const found = exact ?? all.find((el) => called(nameOf(el), want));
    if (found) return found;
  }
  return null;
}

/** What the person sees of a control: a tick box with its words, not the small square alone; the words a file box hides behind; the top bar's search, whole. */
export function seenAs(el: HTMLElement): HTMLElement {
  if (!(el instanceof HTMLInputElement)) return el;
  return (el.type === "file" ? el.labels?.[0] : el.type === "checkbox" || el.type === "radio" ? el.closest("label") : el.closest<HTMLElement>(".global-search form")) ?? el;
}

/** What is lit for a target: a label only as far as its words go, however wide its row. */
export function boxOf(el: HTMLElement): DOMRect {
  const seen = seenAs(el);
  if (seen.tagName !== "LABEL" || typeof Range.prototype.getBoundingClientRect !== "function") return seen.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(seen);
  return words.getBoundingClientRect();
}
