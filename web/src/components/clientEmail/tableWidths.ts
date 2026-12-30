// How wide someone made the columns of a table of candidates, kept in this
// browser for the next one they put in an email (1.302.0), beside the details
// and the layout they choose there (Shortlist.tsx). Kept by what a column
// shows, not by its place: a table with other details in it has the widths of
// those it shares, and a detail never resized is as wide as its words need.
import { ownPartEnd } from "./editorPlaces";
import { DETAILS, NAMES, type Widths } from "./shortlistHtml";

const KEY = "hiringplug.shortlist.widths";

/** The widths kept, in pixels inside the cell. */
export function keptWidths(): Widths {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(Object.entries(kept ?? {}).filter((w): w is [string, number] => typeof w[1] === "number" && w[1] > 0));
  } catch {
    return {}; // not there, or not ours
  }
}

const heading = (cell: HTMLTableCellElement | undefined) => cell?.textContent.trim();

/** What a column of a candidates' table shows; undefined: one the writer added themselves. */
function columnId(table: HTMLTableElement, at: number): string | undefined {
  const says = heading(table.rows[0]?.cells[at]);
  const named = says === NAMES.label ? NAMES : DETAILS.find((d) => d.label === says);
  if (named && !("key" in named && named.key)) return named.id; // the names, or Remark
  // The values in it say it even where its heading was reworded, to another detail's too.
  const key = [...table.rows].map((r) => r.cells[at]?.querySelector("[data-field]")?.getAttribute("data-field")).find(Boolean);
  return (DETAILS.find((d) => key && d.key === key) ?? named)?.id ?? (at === 0 ? NAMES.id : undefined);
}

/** The message's own tables of candidates, not one quoted from another email: by HyPlug's mark, else (a draft Outlook gave back) by a heading. */
export function ownTables(box: HTMLElement): HTMLTableElement[] {
  const end = ownPartEnd(box);
  return [...box.querySelectorAll("table")].filter((table) => !(end && (end.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING))
    && (table.closest("[data-candidate-summary]") ?? [...table.rows[0]?.cells ?? []].some((c) => heading(c) === NAMES.label)));
}

/**
 * Tables of candidates stand as wide as their columns were set, also in a message box with less room (the docked window),
 * which then scrolls sideways: fitted to it, a draft opened again would look as if the widths were lost.
 */
export function standAsSet(box: HTMLElement) {
  for (const cell of ownTables(box).flatMap((table) => [...table.rows].flatMap((r) => [...r.cells]))) {
    if (Number(cell.getAttribute("width")) > 0) cell.style.minWidth = `${String(Number(cell.getAttribute("width")))}px`;
  }
}

/** Keeps the widths the columns of one of ownTables were just given. */
export function keepWidths(table: HTMLTableElement) {
  const widths = keptWidths();
  [...table.rows[0]?.cells ?? []].forEach((cell, at) => {
    const id = columnId(table, at), width = Number(cell.getAttribute("width"));
    if (id && width > 0) widths[id] = width;
  });
  try { window.localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* private window: not kept */ }
}
