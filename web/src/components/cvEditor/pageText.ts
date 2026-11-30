// The words on a CV Studio page as HTML and back: **bold** shown bold, every
// other value escaped (a CV's words are never markup), and the page read back
// into CV Studio's structure by the data-* paths each editable part carries.

export type Cv = Record<string, unknown>;
export interface Level { text: string; level: number }

// CV Studio's renderer (generate.js) takes a leading list marker off a bullet
// before matching it to its indent: the same pattern, so the keys agree.
const MARKER = /^\s*(?:[•●▪◦‣∙·▶►➤⁃»›]|\((?:[ivxlcdmIVXLCDM]{1,7}|[a-zA-Z]|\d{1,3})\)|\d{1,3}[.)](?=\s|[^\W\d_])|\d{1,3}-(?=\s)|(?:[a-z]|[ivxlcdm]{2,7})[.)-](?=\s)|[*‐-―-](?=\s|[^\W\d_]))\s*/;

/** A bullet as CV Studio's renderer matches it to its indent: its marker off, lower case, spaces collapsed. */
export function matchKey(text: string): string {
  let value = text;
  for (let i = 0; i < 5; i += 1) {
    const stripped = value.replace(MARKER, "");
    if (stripped === value) break;
    value = stripped;
  }
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A value as HTML: escaped, with **bold** in bold. */
export function toHtml(text: unknown): string {
  const s = typeof text === "string" ? text : "";
  return s.split(/(\*\*[^*]+\*\*)/g).map((part) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? `<b>${escape(part.slice(2, -2))}</b>` : escape(part)).join("");
}

/** What a node says as typed: bold marked, line breaks as spaces, spacing kept for now. */
function collect(node: Node): string {
  let out = "";
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) out += child.textContent ?? "";
    else if (child instanceof HTMLElement) {
      const tag = child.tagName;
      if (tag === "BR") out += " ";
      else if (tag === "B" || tag === "STRONG" || child.style.fontWeight === "bold" || Number(child.style.fontWeight) >= 600) {
        // The spaces at the edges stay outside the marks: "**cloud** operations", never "**cloud**operations".
        const inner = collect(child).replace(/\*\*/g, "");
        const words = inner.trim();
        const lead = /^\s/.test(inner) ? " " : "";
        const trail = /\s$/.test(inner) ? " " : "";
        out += words ? `${lead}**${words}**${trail}` : inner;
      } else out += (tag === "DIV" || tag === "P" ? " " : "") + collect(child);
    }
  });
  return out;
}

/** A value as the page shows it on one line. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** A text of lines as the page shows it: its lines, blank ones left out. */
const oneLines = (v: unknown) => (typeof v === "string" ? v.split("\n").map(oneLine).filter(Boolean).join("\n") : "");

/** What a part of the page says, bold kept as **bold**, on one line. */
export function fromNode(node: Node): string {
  return collect(node).replace(/\s+/g, " ").trim();
}

const segments = (path: string) => path.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p));

/** Sets a value at a path ("work_experiences.0.roles.1.title"), making the way there. */
export function setPath(cv: Cv, path: string, value: unknown) {
  const keys = segments(path);
  let at: Record<string | number, unknown> = cv;
  keys.slice(0, -1).forEach((k, i) => {
    const next = at[k];
    if (next === null || typeof next !== "object") at[k] = typeof keys[i + 1] === "number" ? [] : {};
    at = at[k] as Record<string | number, unknown>;
  });
  const last = keys.at(-1);
  if (last !== undefined) at[last] = value;
}

/** The value at a path, or undefined. */
export function getPath(cv: Cv, path: string): unknown {
  let at: unknown = cv;
  for (const k of segments(path)) {
    if (at === null || typeof at !== "object") return undefined;
    at = (at as Record<string | number, unknown>)[k];
  }
  return at;
}

/** A list's items with words in them, and the indent of each that has one. */
function items(list: Element, levels: Level[]): string[] {
  const out: string[] = [];
  const lines = list.querySelectorAll(":scope > li, :scope > ul > li");
  if (lines.length === 0) { // the list emptied, then typed into: the words are kept
    const text = fromNode(list);
    return text ? [text] : [];
  }
  lines.forEach((li) => {
    const text = fromNode(li);
    if (!text) return;
    out.push(text);
    const level = Number((li as HTMLElement).dataset.level ?? 0);
    if (level > 0) levels.push({ text: matchKey(text), level });
  });
  return out;
}

/**
 * The page read back into CV Studio's structure: base (as read) with every
 * edited part put back where its path says, and the indent of each bullet.
 */
export function readPage(root: HTMLElement, base: Cv): { cv: Cv; levels: Level[] } {
  const cv = structuredClone(base);
  const levels: Level[] = [];
  root.querySelectorAll<HTMLElement>("[data-field]").forEach((el) => {
    // A part left blank that the CV never had stays out of it; one not
    // changed keeps its value exactly as it was.
    const path = el.dataset.field ?? "";
    const value = fromNode(el);
    const was = getPath(base, path);
    if (typeof was === "string" && value === oneLine(was)) return;
    if (value !== "" || was !== undefined) setPath(cv, path, value);
  });
  root.querySelectorAll<HTMLElement>("[data-list]").forEach((el) => {
    const path = el.dataset.list ?? "";
    const lines = items(el, levels);
    if (el.dataset.joined !== "true") setPath(cv, path, lines);
    else if (lines.join("\n") !== oneLines(getPath(base, path))) setPath(cv, path, lines.join("\n")); // lines of one text
  });
  root.querySelectorAll<HTMLElement>("[data-bullets]").forEach((el) => {
    const out: unknown[] = [];
    Array.from(el.children).forEach((part) => {
      if (!part.classList.contains("cvp-group")) out.push(...items(part, levels));
      else {
        const heading = part.querySelector("[data-heading]");
        const list = part.querySelector(".cvp-list");
        const under = list ? items(list, levels) : [];
        const text = heading ? fromNode(heading) : "";
        if (text || under.length) out.push({ heading: text, bullets: under });
      }
    });
    setPath(cv, el.dataset.bullets ?? "", out);
  });
  dropBlank(cv);
  return { cv, levels };
}

const blank = (v: unknown): boolean => v === undefined || v === null || v === ""
  || (Array.isArray(v) && v.every(blank))
  || (typeof v === "object" && !Array.isArray(v) && Object.values(v).every(blank));

/** A job or school added and left blank stays out of the CV (it would print as an empty line). */
function dropBlank(cv: Cv) {
  for (const key of ["work_experiences", "education"]) {
    const list = cv[key];
    if (Array.isArray(list)) cv[key] = (list as unknown[]).filter((entry) => !blank(entry));
  }
}

/** The level each bullet starts at, by its words. */
export function levelsByKey(levels: readonly Level[]): Map<string, number> {
  return new Map(levels.map((l) => [l.text, l.level]));
}
