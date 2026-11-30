// Searching your calendar for invites, past and upcoming (HyPlug's copy:
// everything made in HyPlug, and Outlook invites since it was connected).
// The matches show as cards, newest first, coloured by kind; a card opens the
// invite, and its calendar button shows that day.
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CalendarIcon, CloseIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { useDebounced } from "../useDebounced";

type Event = Schemas["CalendarEvent"];
type When = "all" | "past" | "upcoming";

/** At least this many letters before searching. */
export const SEARCH_FROM = 2;

const KIND: Record<string, string> = {
  interview: "Interview", interview_invitation: "Interview invite", booking: "Booking", outlook: "Outlook", local: "Appointment",
};

/** The search box in the calendar's toolbar. */
export function CalendarSearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="calendar-search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="search" aria-label="Search invites" placeholder="Search invites" value={value} maxLength={100}
        onChange={(e) => { onChange(e.target.value); }} onKeyDown={(e) => { if (e.key === "Escape" && value) { e.stopPropagation(); onChange(""); } }} />
      {value && <button type="button" className="calendar-search-clear" aria-label="Clear the search" title="Clear the search" onClick={() => { onChange(""); }}><CloseIcon /></button>}
    </span>
  );
}

/** The words typed, marked wherever they are in a piece of text. */
export function Marked({ text, words }: { text: string; words: string[] }): ReactNode {
  const found = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!found.length || !text) return text;
  const parts = text.split(new RegExp(`(${found.join("|")})`, "gi"));
  return parts.map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}

const initials = (name: string) => name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
const whenLabel = (e: Event) => {
  const start = new Date(e.startsAt);
  const day = start.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return e.allDay ? `${day} · All day` : `${day} · ${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
};

/** The invites found for what was typed, as cards. */
export function CalendarSearchResults({ search, onOpen, onShowDay }: {
  search: string; onOpen: (e: Event) => void; onShowDay: (day: Date) => void;
}) {
  const q = useDebounced(search.trim(), 250);
  const [when, setWhen] = useState<When>("all");
  const found = useQuery({
    queryKey: ["calendar", "search", q],
    queryFn: async () => unwrap(await api.GET("/v1/calendar/events/search", { params: { query: { q } } })),
    enabled: q.length >= SEARCH_FROM,
  });
  const words = q.split(/\s+/);
  const now = found.dataUpdatedAt; // past or upcoming as of when they were found
  const all = found.data?.items ?? [];
  const shown = all.filter((e) => when === "all" || (when === "past") === (new Date(e.endsAt).getTime() < now));
  const settling = q !== search.trim() || found.isPending;
  return (
    <div className="calendar-search-results" role="region" aria-label="Invites found">
      <ErrorMessage error={found.error} />
      <div className="calendar-search-count">
        <span role="status">{settling ? "Searching…" : `${String(all.length)}${found.data?.more ? "+" : ""} invite${all.length === 1 ? "" : "s"}`}</span>
        <span className="calendar-search-when" role="group" aria-label="Which invites">
          {(["all", "past", "upcoming"] as const).map((w) => (
            <button key={w} type="button" aria-pressed={when === w} onClick={() => { setWhen(w); }}>{w.charAt(0).toUpperCase() + w.slice(1)}</button>
          ))}
        </span>
      </div>
      {found.data?.more && <p className="muted small">The newest 50 are shown: add a word to narrow them.</p>}
      {!settling && found.isSuccess && shown.length === 0 && (
        <p className="muted">No {when === "all" ? "" : `${when} `}invites match “{q}”. HyPlug searches its own copy: everything made here, and Outlook invites since you connected Outlook.</p>
      )}
      <div className="calendar-hits">
        {shown.map((e) => {
          const past = new Date(e.endsAt).getTime() < now;
          const cancelled = e.status === "cancelled"; // in HyPlug, Outlook not yet told
          const people = e.attendees.map((a) => a.name?.trim() || a.email);
          return (
            <article key={e.id} className={`calendar-hit calendar-hit-${e.source}${past ? " past" : ""}${cancelled ? " cancelled" : ""}`}>
              <div className="calendar-hit-when"><span>{whenLabel(e)}</span><span className="calendar-hit-kind">{cancelled ? "Cancelled" : KIND[e.source] ?? e.source}</span></div>
              <button type="button" className="calendar-hit-open" onClick={() => { onOpen(e); }}><Marked text={e.title} words={words} /></button>
              {(people.length > 0 || e.location) && (
                <div className="calendar-hit-people">
                  {people.slice(0, 3).map((p) => <span key={p} className="calendar-hit-face" aria-hidden="true">{initials(p)}</span>)}
                  <span><Marked text={[people.slice(0, 3).join(", ") + (people.length > 3 ? ` +${String(people.length - 3)}` : ""), e.location].filter(Boolean).join(" · ")} words={words} /></span>
                </div>
              )}
              <button type="button" className="calendar-hit-day" aria-label={`Show ${whenLabel(e)} in the calendar`} title="Show the day in the calendar"
                onClick={() => { onShowDay(new Date(e.startsAt)); }}><CalendarIcon /></button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
