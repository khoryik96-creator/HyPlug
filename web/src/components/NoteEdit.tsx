// Editing a saved note in place (1.156.0), in the reader of Notes and
// activity: a call in the sections it was written in (and, for a client
// meeting or internal interview, the colleagues who joined), pre-filled; any
// other note as its text, tags with @ as when writing it (a screening or
// reference note written as text, or with @ tags, too). /date picks a day to
// be reminded of it, as when writing one (1.184.1): Save sends the days in
// it from today on, and the server adds only those it does not remind of
// yet (a day taken out of the words keeps its reminder). A call's outcome
// is changed or taken off with a tap (1.195.0). Save and Cancel.
// Its kind, date and sensitive mark stay as logged, so the dashboard's counts
// do not move. Never the new-call draft of the call pages: that is kept for
// a call not saved yet, and editing neither reads nor writes it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";

import { api, ApiError, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey, screeningCallsKey } from "../api/keys";
import { NOTE_KIND } from "../labels";
import { AttendeePicker, JOINABLE, myUserId } from "./AttendeePicker";
import { CallItems, type CallAnswers, type CallList, callNote } from "./CallItems";
import { useCallOutcome } from "./CallOutcome";
import { listenBoth, useDateShortcut } from "./DateShortcut";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { useMentionPicker } from "./MentionPicker";
import { tagsIn } from "./mentions";
import { MAX_REMINDERS } from "./noteDates";
import {
  callListOf, callPartsOf, heldText, lacks, sectionsNotReadText, sectionsOfNote, SOMEONE_ELSE_CHANGED, withGoneSections, writtenAsText,
} from "./noteEditing";
import { notificationsKey } from "./Notifications";
import { notAllowed } from "./refused";
import { type Option, useFieldSettings } from "./useFieldSettings";

type Note = Schemas["Note"];
type Change = Omit<Schemas["NoteUpdate"], "version">;

/** Saves an edit of the note from the version it was read at; done once saved. */
function useEditNote(note: Note, onDone: () => void) {
  const client = useQueryClient();
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: notesKey(note.subjectType, note.subjectId) }),
    client.invalidateQueries({ queryKey: activityKey(note.subjectType, note.subjectId) }),
    ...(note.subjectType === "candidate" ? [client.invalidateQueries({ queryKey: screeningCallsKey(note.subjectId) })] : []),
  ]);
  const save = useMutation({
    mutationFn: async (change: Change) => unwrap(await api.PATCH("/v1/notes/{noteId}", {
      params: { path: { noteId: note.id } }, body: { ...change, version: note.version },
    })),
    onSuccess: async (_saved, change) => {
      await refresh();
      if (change.attendees) await client.invalidateQueries({ queryKey: ["reports"] }); // the credit moves on the dashboards
      if (change.mentions || change.reminders) await client.invalidateQueries({ queryKey: notificationsKey });
      if (change.reminders) await client.invalidateQueries({ queryKey: ["tasks"] }); // its reminders: in your tasks
      onDone();
    },
  });
  const stale = save.error instanceof ApiError && save.error.code === "CONFLICT_STALE_VERSION";
  const problem = stale ? (
    <div role="alert" className="error note-edit-stale">
      <p>{SOMEONE_ELSE_CHANGED}</p>
      <button type="button" onClick={() => { void refresh().then(onDone); }}>Reload</button>
    </div>
  ) : <ErrorMessage error={save.error} fields />;
  return { save, problem };
}

/** The change with the days written in the note from today on (/date): the server adds those it does not remind of yet. */
function withReminders(change: Change, reminders: string[]): Change {
  return reminders.length > 0 ? { ...change, reminders } : change;
}

/** A call's outcome as edited (1.195.0): changed, taken off (null) or as it was (left out); Call back's day with /date's. */
function withOutcome(change: Change, note: Note, ended: { outcome: Schemas["CallOutcome"] | null; reminders: string[] }, dates: string[]): Change {
  const outcome = ended.outcome !== (note.outcome ?? null) ? { outcome: ended.outcome } : {};
  return withReminders({ ...change, ...outcome }, [...new Set([...dates, ...ended.reminders])]);
}

/** Nothing to save: the note, its outcome and its reminders as they were. */
const unchanged = (change: Change) => Object.keys(change).length === 0;

/** Keyboard and screen-reader users land in the editor when it opens (the Edit button they pressed is gone). */
function useFocusFirst(form: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("textarea:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled])")?.focus();
  }, [form]);
}

/** Save waits while saving or while something must be taken out first; Cancel only while saving (it always leaves). */
function Buttons({ busy, blocked = false, onCancel }: { busy: boolean; blocked?: boolean; onCancel: () => void }) {
  return (
    <div className="row full note-edit-actions">
      <button type="submit" disabled={busy || blocked}>Save</button>
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      <span className="muted small">Its date and kind stay as logged: the dashboard&apos;s counts do not change.</span>
    </div>
  );
}

/**
 * Above the form: that the role may no longer edit it, or why a call shows the sections it was written in
 * (the company's not read); nothing otherwise.
 */
function Notice({ text }: { text?: string | null }) {
  return text ? <p className="muted small full note-edit-notice" role="status">{text}</p> : null;
}

/** A call in its sections, pre-filled, with who joined a meeting or interview. */
function CallEdit({ note, list, items, onDone, notice }: {
  note: Note; list: CallList; items: Option[]; onDone: () => void; notice?: string | null;
}) {
  const [start] = useState(() => callPartsOf(note.body, items));
  const [answers, setAnswers] = useState<CallAnswers>(start.answers);
  const [other, setOther] = useState(start.other);
  const joinable = JOINABLE.has(note.kind);
  const was = note.attendees.map((a) => a.id);
  const [attendees, setAttendees] = useState<string[]>(was);
  const { save, problem } = useEditNote(note, onDone);
  const body = callNote(items, answers, other);
  const sameJoined = attendees.length === was.length && attendees.every((id, i) => id === was[i]);
  const dates = useDateShortcut({ value: other, onValue: setOther });
  const ended = useCallOutcome({ kind: note.kind, text: body, initial: note.outcome ?? null });
  const tooMany = new Set([...dates.reminders, ...ended.reminders]).size > MAX_REMINDERS;
  const form = useRef<HTMLFormElement>(null);
  useFocusFirst(form);
  return (
    <form ref={form} className="form-grid note-edit" aria-label={`Edit the ${NOTE_KIND[note.kind].toLowerCase()}`} onSubmit={(e) => {
      e.preventDefault();
      if (tooMany) return;
      const change: Change = {};
      if (body !== callNote(items, start.answers, start.other)) change.body = body;
      if (joinable && !sameJoined) change.attendees = attendees;
      const send = withOutcome(change, note, ended, change.body === undefined ? [] : dates.reminders);
      if (unchanged(send)) onDone(); // nothing changed
      else save.mutate(send);
    }}>
      <Notice text={notice} />
      {start.held && <p className="muted small full">{heldText(start.held)} (stays as logged)</p>}
      {joinable && <AttendeePicker subjectType={note.subjectType} subjectId={note.subjectId} value={attendees} onChange={setAttendees}
        sensitive={note.sensitive} writerId={note.authorId} known={note.attendees} />}
      <CallItems list={list} items={items} answers={answers} onChange={setAnswers} />
      <div className="full mention-box">
        <Field label="Other notes" error={fieldErrors(save.error).body}>
          <KeepCaretTextarea rows={3} value={other} onValue={setOther} placeholder={dates.offered ? "Type /date for a reminder" : undefined} {...dates.boxProps} />
        </Field>
        {dates.panel}
        {dates.said}
      </div>
      <Buttons busy={save.isPending} blocked={tooMany} onCancel={onDone} />
      <div className="full">{problem}</div>
    </form>
  );
}

/** Any other note as its text (general notes, notes of a call, interviews), inline; tags with @ as when writing. */
function TextEdit({ note, onDone, notice }: { note: Note; onDone: () => void; notice?: string | null }) {
  const held = /^Call on \d{1,2} [A-Z][a-z]{2} \d{4} by [^\n]+\n\n/.exec(note.body)?.[0] ?? "";
  const [text, setText] = useState(note.body.slice(held.length));
  const tags = useMentionPicker({ subjectType: note.subjectType, subjectId: note.subjectId, value: text, onValue: setText, sensitive: note.sensitive });
  const { save, problem } = useEditNote(note, onDone);
  // Who is tagged now: those named in it, whoever was tagged before still among them (one who has left too).
  // A tag is taken out only when its "@Name" was in the text opened and is no longer: one whose name is
  // not there (renamed since, or tagged through the API) stays tagged however the words change.
  const opened = note.body.slice(held.length);
  const ids = [...new Set([
    ...note.mentions.filter((m) => tagsIn(text, [m.name]).length > 0 || tagsIn(opened, [m.name]).length === 0).map((m) => m.id),
    ...tags.tagged.map((t) => t.id),
  ])];
  const was = note.mentions.map((m) => m.id);
  const sameTags = ids.length === was.length && ids.every((id) => was.includes(id));
  const dates = useDateShortcut({ value: text, onValue: setText });
  const ended = useCallOutcome({ kind: note.kind, text, initial: note.outcome ?? null });
  const blocked = tags.cannotReadIt.length > 0 || new Set([...dates.reminders, ...ended.reminders]).size > MAX_REMINDERS;
  const form = useRef<HTMLFormElement>(null);
  useFocusFirst(form);
  return (
    <form ref={form} className="form-grid note-edit" aria-label="Edit the note" onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim() || blocked) return;
      const change: Change = {};
      if (text.trim() !== opened.trim()) change.body = text;
      if (!sameTags) change.mentions = ids;
      const send = withOutcome(change, note, ended, change.body === undefined && change.mentions === undefined ? [] : dates.reminders);
      if (unchanged(send)) onDone();
      else save.mutate(send);
    }}>
      <Notice text={notice} />
      {held && <p className="muted small full">{heldText(held)} (stays as logged)</p>}
      <div className="full mention-box">
        <Field label="Note" error={fieldErrors(save.error).body}>
          <textarea required rows={Math.min(14, Math.max(4, text.split("\n").length + 1))} value={text}
            onChange={(e) => { setText(e.target.value); }} placeholder={dates.offered ? "Type @ to tag a teammate, /date for a reminder" : "Type @ to tag a teammate"}
            {...listenBoth(tags.boxProps, dates.boxProps)} />
        </Field>
        {tags.list}
        {dates.panel}
      </div>
      {dates.said && <div className="full">{dates.said}</div>}
      {tags.tagged.length > 0 && <p className="muted small full mention-who">Tagged: {tags.tagged.map((t) => t.name).join(", ")}. Anyone newly tagged is told in their bell once it is saved.</p>}
      {tags.cannotReadIt.length > 0 && <p className="warning small full" role="alert">{tags.cannotReadIt.map((t) => t.name).join(", ")} cannot read sensitive notes: take the tag out.</p>}
      <Buttons busy={save.isPending} blocked={blocked} onCancel={onDone} />
      <div className="full">{problem}</div>
    </form>
  );
}

/** Opened although the role may not edit it (the role changed since the page loaded): says so plainly, never Loading…. */
function NotAllowed({ text, onDone }: { text: string; onDone: () => void }) {
  return (
    <div role="alert" className="error note-edit-refused">
      <p>{text}</p>
      <button type="button" className="secondary" onClick={onDone}>Close</button>
    </div>
  );
}

/**
 * The editor for a saved note: the form it was written with, pre-filled. It edits the note as it was
 * when Edit was pressed, its version too: the notes refetched meanwhile (back to the tab, another save)
 * do not change what Save is based on, so someone else's change is never overwritten (a 409 instead).
 * `permissions`: the viewer's; a role that may not edit it is told so, naming the permission, in place of
 * the form (the server refuses the save anyway). When the role changes while the form is open, the form
 * says so and stays: what was typed is never taken away.
 */
export function NoteEdit({ note, onDone, permissions }: { note: Note; onDone: () => void; permissions: readonly Permission[] }) {
  const [opened] = useState(note);
  const [me] = useState(myUserId);
  const missing = lacks("edit", opened, me, permissions);
  const [allowed] = useState(missing === null); // when it was opened
  const list = callListOf(opened);
  const sections = useSectionsOnce(list, opened.body);
  const refused = missing && notAllowed(missing);
  if (refused && !allowed) return <NotAllowed text={refused} onDone={onDone} />;
  if (!list) return <TextEdit note={opened} onDone={onDone} notice={refused} />;
  if (!sections) return <p className="muted">Loading…</p>;
  const notice = refused ?? sections.notice;
  if (writtenAsText(opened, sections.items)) return <TextEdit note={opened} onDone={onDone} notice={notice} />;
  return <CallEdit note={opened} list={list} items={sections.items} onDone={onDone} notice={notice} />;
}

/**
 * The sections to edit a call in, as first settled: the company's once read (a call's sections are
 * theirs, and one HyPlug no longer asks for that it was written in), or, once that read failed, those the note was written in and HyPlug's own, with why. Never
 * waits on a failed read: a role without settings:read is refused it, and Loading… stayed for ever;
 * editing your own note does not need it. Kept while the form is open: a read tried again meanwhile (a
 * part mounting, back to the tab) neither takes the form away nor changes its sections under what was
 * typed.
 */
function useSectionsOnce(list: CallList | null, body: string): { items: Option[]; notice: string | null } | null {
  const settings = useFieldSettings();
  const [kept, setKept] = useState<{ items: Option[]; notice: string | null } | null>(null);
  if (kept === null && list && (settings.loaded || settings.error)) {
    const now = settings.loaded
      ? { items: withGoneSections(list, settings.options(list), body), notice: null }
      : { items: sectionsOfNote(body, settings.options(list)), notice: sectionsNotReadText(settings.error) };
    setKept(now);
    return now;
  }
  return kept;
}
