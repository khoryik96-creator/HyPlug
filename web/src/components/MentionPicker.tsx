// Tagging teammates with @ in a note (1.114.0): typing @ in the note lists
// the teammates who can read it (those who see the record; with Sensitive
// ticked, only those who may read sensitive notes). The arrows and Enter, or
// a click, put the name in; Escape closes the list. Whoever is still tagged
// when the note is saved is told in their bell.
import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, type SyntheticEvent, useId, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { mentionableKey } from "../api/keys";
import { matching, mentionAt, putMention, taggedIn, type Teammate, withTags } from "./mentions";

type Props = { subjectType: Schemas["NoteSubjectType"]; subjectId: string; value: string; onValue: (v: string) => void; sensitive: boolean };

export function useMentionPicker({ subjectType, subjectId, value, onValue, sensitive }: Props) {
  const listId = useId();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState<number | null>(null); // null: the note is not being typed in
  const [wanted, setWanted] = useState(() => value.includes("@")); // asked for once the note is first typed in, or opened with an @ in it
  const [at, setAt] = useState(0);
  // Closed for the @ at this place while what follows it starts the same (a name chosen, or Escape):
  // editing back into it opens the list again.
  const [closed, setClosed] = useState<{ start: number; query: string } | null>(null);
  const team = useQuery({
    queryKey: mentionableKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/notes/mentionable", { params: { query: { subjectType, subjectId } } })).items,
    enabled: wanted,
    staleTime: 5 * 60_000,
  });
  // Yourself too (1.129.0): a note tagging you reminds you in your bell.
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), enabled: wanted, staleTime: 5 * 60_000 });
  const offered = (team.data ?? []).filter((t) => !sensitive || t.seesSensitive);
  const typing = caret === null ? null : mentionAt(value, caret);
  const items = typing ? matching(offered, typing.query) : [];
  const isClosed = typing !== null && closed !== null && typing.start === closed.start && typing.query.startsWith(closed.query);
  const shown = typing !== null && !isClosed && items.length > 0;
  const current = Math.min(at, items.length - 1);

  const choose = (t: Teammate) => {
    if (!typing || caret === null) return;
    const next = putMention(value, typing.start, caret, t.name);
    onValue(next.value);
    setCaret(next.caret);
    setAt(0);
    setClosed({ start: typing.start, query: t.name }); // chosen: Enter goes back to making a new line
    const el = box.current;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); });
  };
  const track = (e: SyntheticEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    setCaret(e.currentTarget.selectionStart);
    setWanted(true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    box.current = e.currentTarget;
    if (!shown) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => (Math.min(i, items.length - 1) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const pick = items[current];
      if (pick) choose(pick);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); setClosed({ start: typing.start, query: typing.query }); // the list closes, not what it is in
    }
  };
  const tagged = taggedIn(value, team.data ?? []);
  return {
    /** For the note's text box. */
    boxProps: {
      onFocus: track, onSelect: track, onInput: track, onClick: track, onKeyDown,
      onBlur: () => { setCaret(null); },
      "aria-controls": shown ? listId : undefined,
      "aria-activedescendant": shown ? `${listId}-${String(current)}` : undefined,
    },
    /** The teammates to choose from, under the note (while an @ is typed). */
    list: shown && (
      <ul id={listId} className="address-suggestions mention-suggestions" role="listbox" aria-label="Teammates to tag">
        {items.map((t, i) => (
          <li key={t.id} id={`${listId}-${String(i)}`} role="option" aria-selected={i === current}
            // Before the note loses focus, so the choice is not lost.
            onMouseDown={(e) => { e.preventDefault(); choose(t); }}>
            <strong>{t.name}</strong>{t.id === me.data?.user.id && <span className="muted"> (you: a reminder)</span>}
          </li>
        ))}
      </ul>
    ),
    /** Who is tagged in the note as it is. */
    tagged,
    /** An @ is in it and who it may mean is still being read: saved now, it would tag nobody. */
    looking: team.isLoading && value.includes("@"),
    /** Those tagged who may not read a sensitive note (when it is one). */
    cannotReadIt: sensitive ? tagged.filter((t) => !t.seesSensitive) : [],
  };
}

/** A note's text with the teammates tagged in it highlighted. */
export function NoteText({ body, mentions }: { body: string; mentions: readonly { name: string }[] }) {
  if (mentions.length === 0) return body;
  return withTags(body, mentions.map((m) => m.name)).map((p, i) =>
    p.tag ? <mark key={i} className="mention">{p.text}</mark> : p.text);
}
