// Who else joined a client meeting or an internal interview (1.155.0): pick
// the colleagues who were there, so it counts on their dashboards too and no
// one keys it in twice; they are told in their bell (1.296.0). Searchable,
// each picked one a chip; you are credited already as its writer, so you are
// not offered. Only teammates who may read the note are offered (those who
// see the record; with Sensitive ticked, only those who may read sensitive
// notes). Usually one to five; at most ten.
import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { mentionableKey } from "../api/keys";
import { getToken, tokenClaims } from "../auth";
import { matching, type Teammate } from "./mentions";
import "./attendees.css";

/** The most people a note can list as having joined it (the server checks it too). */
export const MAX_ATTENDEES = 10;

/** The note kinds people can join. */
export const JOINABLE = new Set<Schemas["NoteKind"]>(["client_meeting", "internal_interview"]);

/** "With Aisyah Rahman, Ben Lee". */
export const withNames = (people: readonly { name: string }[]) => `With ${people.map((p) => p.name).join(", ")}`;

/** The person signed in in this tab (from their sign-in; null when it cannot be read). */
export function myUserId(): string | null {
  try {
    return tokenClaims(getToken())?.sub || null;
  } catch {
    return null; // storage refused
  }
}

const initials = (name: string) => name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();

export function AttendeePicker({ subjectType, subjectId, value, onChange, sensitive = false, label = "Colleagues who joined", writerId, known = [] }: {
  subjectType: Schemas["NoteSubjectType"]; subjectId: string;
  value: string[]; onChange: (ids: string[]) => void;
  /** The note is sensitive: only who may read sensitive notes can be picked. */
  sensitive?: boolean;
  label?: string;
  /** Whoever writes (or wrote) the note: credited already, not offered (you, unless given). */
  writerId?: string;
  /** Names already known (a saved note's), until the colleagues load. */
  known?: readonly { id: string; name: string }[];
}) {
  const listId = useId();
  const labelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const team = useQuery({
    queryKey: mentionableKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/notes/mentionable", { params: { query: { subjectType, subjectId } } })).items,
    staleTime: 5 * 60_000,
  });
  const [writer] = useState(() => writerId ?? myUserId());
  const everyone = (team.data ?? []).filter((t) => t.id !== writer);
  const offered = everyone.filter((t) => !value.includes(t.id) && (!sensitive || t.seesSensitive));
  const items: Teammate[] = query.trim() ? matching(offered, query, 50) : [...offered].sort((a, b) => a.name.localeCompare(b.name));
  const full = value.length >= MAX_ATTENDEES;
  const shown = open && !full && items.length > 0;
  const current = Math.min(at, items.length - 1);
  const nameOf = (id: string) => everyone.find((t) => t.id === id)?.name ?? known.find((k) => k.id === id)?.name ?? (team.data ? "Someone" : "…");
  // Picked before Sensitive was ticked: they could not read the note, so it would not save.
  const cannotRead = sensitive ? everyone.filter((t) => value.includes(t.id) && !t.seesSensitive) : [];

  const add = (t: Teammate) => {
    onChange([...value, t.id]);
    setQuery("");
    setAt(0);
    input.current?.focus();
  };
  const remove = (id: string) => { onChange(value.filter((v) => v !== id)); input.current?.focus(); };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (items.length > 0) setAt((i) => (Math.min(i, items.length - 1) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (e.key === "Enter" && shown) {
      e.preventDefault(); // a pick, not the form sent
      const pick = items[current];
      if (pick) add(pick);
    } else if (e.key === "Escape" && shown) {
      e.preventDefault(); e.stopPropagation(); setOpen(false);
    } else if (e.key === "Backspace" && query === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };
  return (
    <div className="attendees full">
      <span id={labelId} className="attendees-label">{label}</span>
      <div className="attendees-box" onClick={() => { input.current?.focus(); }}>
        {value.map((id) => (
          <span key={id} className={`attendee-chip${cannotRead.some((t) => t.id === id) ? " warn" : ""}`}>
            <span className="avatar" aria-hidden="true">{initials(nameOf(id))}</span>{nameOf(id)}
            <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={(e) => { e.stopPropagation(); remove(id); }}>×</button>
          </span>
        ))}
        <input ref={input} role="combobox" aria-labelledby={labelId} aria-autocomplete="list" aria-expanded={shown}
          aria-controls={shown ? listId : undefined} aria-activedescendant={shown ? `${listId}-${String(current)}` : undefined}
          placeholder={full ? `At most ${String(MAX_ATTENDEES)}` : value.length === 0 ? "Add the colleagues who joined" : "Add someone else"}
          disabled={full} value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setAt(0); }}
          onFocus={() => { setOpen(true); }} onBlur={() => { setOpen(false); }} onKeyDown={onKeyDown} />
        {shown && (
          <ul id={listId} className="address-suggestions attendee-suggestions" role="listbox" aria-label="Colleagues to add">
            {items.map((t, i) => (
              <li key={t.id} id={`${listId}-${String(i)}`} role="option" aria-selected={i === current}
                // Before the box loses focus, so the pick is not lost.
                onMouseDown={(e) => { e.preventDefault(); add(t); }}>
                <span className="avatar" aria-hidden="true">{initials(t.name)}</span>{t.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && !full && query.trim() !== "" && items.length === 0 && team.data && (
        <small className="muted">No one else by that name can read this note.</small>
      )}
      {cannotRead.length > 0 && (
        <small className="error" role="alert">{cannotRead.map((t) => t.name).join(", ")} cannot read sensitive notes: remove them, or untick Sensitive.</small>
      )}
      {value.length > 0 && cannotRead.length === 0 && (
        <small className="muted">Whoever you add is told in their bell once it is saved, and it counts on their dashboard too.</small>
      )}
    </div>
  );
}
