// How wide someone made the columns of a table of candidates, kept in this
// browser for the next one they put in an email (1.302.0), beside the details
// and the layout they choose there (Shortlist.tsx). Kept by what a column
// shows, not by its place: a table with other details in it has the widths of
// those it shares, and a detail never resized is as wide as its words need.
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

/** Keeps the widths a table's columns were just given, when it is one of candidates (also in a draft opened again). */
export function keepWidths(table: HTMLTableElement) {
  const headings = [...table.rows[0]?.cells ?? []];
  if (!table.closest("[data-candidate-summary]") && !headings.some((c) => heading(c) === NAMES.label)) return;
  const widths = keptWidths();
  headings.forEach((cell, at) => {
    const id = columnId(table, at), width = Number(cell.getAttribute("width"));
    if (id && width > 0) widths[id] = width;
  });
  try { window.localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* private window: not kept */ }
}
