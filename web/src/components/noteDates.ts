// /date in a note (1.131.0): the day picked is written into the note as
// "📅 12 Dec 2026", and each day still written in it when the note is added
// reminds its author that day (a task in their bell).

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The most days one note reminds of. */
export const MAX_REMINDERS = 5;

/** Whether the note still has "/date" at start as a word of its own (a space, a new line or its end after it). */
export function dateShortcutStill(text: string, start: number): boolean {
  return /^\/date(?:\s|$)/i.test(text.slice(start));
}

/** Where "/date" was just typed, ending at the caret (at the start or after a space): its start, or null. */
export function dateShortcutAt(text: string, caret: number): number | null {
  const start = caret - "/date".length;
  if (start < 0 || text.slice(start, caret).toLowerCase() !== "/date") return null;
  return start === 0 || /\s/.test(text[start - 1] ?? "") ? start : null;
}

/** A day (YYYY-MM-DD) as written in a note: "📅 12 Dec 2026". */
export function dateMark(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `📅 ${String(d)} ${MONTHS[(m ?? 1) - 1] ?? ""} ${String(y)}`;
}

/** The note with "/date" at start replaced by the day; and where the caret goes after it. */
export function putDate(text: string, start: number, day: string): { value: string; caret: number } {
  const mark = dateMark(day);
  const after = text.slice(start + "/date".length);
  const spaced = after.startsWith(" ") || after.startsWith("\n") ? "" : " ";
  return { value: text.slice(0, start) + mark + spaced + after, caret: start + mark.length + spaced.length };
}

/** The days written in a note (YYYY-MM-DD), in order, once each. */
export function remindersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/📅\s*(\d{1,2})\s+([A-Z][a-z]{2})\s+(\d{4})/gu)) {
    const month = MONTHS.indexOf(m[2] ?? "") + 1;
    const day = Number(m[1]);
    const year = Number(m[3]);
    const real = new Date(Date.UTC(year, month - 1, day)); // a day that exists: not 31 Feb
    if (month === 0 || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) continue;
    const iso = `${m[3] ?? ""}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!out.includes(iso)) out.push(iso);
  }
  return out.sort();
}

/**
 * A day (YYYY-MM-DD), days from today: today where the agency is (timeZone, as the bell counts days),
 * or where you are without one.
 */
export function localDay(days = 0, now = new Date(), timeZone?: string): string {
  let y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
      const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      [y, m, d] = [part("year"), part("month") - 1, part("day")];
    } catch { /* a zone this browser does not know: yours */ }
  }
  const day = new Date(Date.UTC(y, m, d + days));
  return `${String(day.getUTCFullYear())}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
}
