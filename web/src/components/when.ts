// Times on notes and activity (1.116.0), short and in the reader's own words:
// today 2:05 pm; Yesterday, 2:05 pm; this week Mon, 2:05 pm; this year 24 Nov;
// before that 24 Nov 2025. The full date is in each time's tooltip.

const startOfDay = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
const daysBefore = (t: Date, now: Date) => Math.round((startOfDay(now) - startOfDay(t)) / 86_400_000);
const clock = (t: Date) => t.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();

/** A note's or change's time, as short as it can be and still clear. */
export function shortWhen(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const days = daysBefore(t, now);
  if (days <= 0) return clock(t);
  if (days === 1) return `Yesterday, ${clock(t)}`;
  if (days < 7) return `${t.toLocaleDateString("en-GB", { weekday: "short" })}, ${clock(t)}`;
  const dayMonth = t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return t.getFullYear() === now.getFullYear() ? dayMonth : `${dayMonth} ${String(t.getFullYear())}`;
}

/** A day (YYYY-MM-DD) in full, e.g. Wednesday 2 December 2026. */
export function fullDay(day: string): string {
  const t = new Date(`${day}T00:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => t.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  return `${part({ weekday: "long" })} ${part({ day: "numeric", month: "long", year: "numeric" })}`;
}

/** The whole date and time, e.g. Wednesday 2 December 2026, 2:05 pm. */
export function fullWhen(iso: string): string {
  const t = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => t.toLocaleDateString("en-GB", o);
  return `${part({ weekday: "long" })} ${part({ day: "numeric", month: "long", year: "numeric" })}, ${clock(t)}`;
}
