// A call written up in the sections a company sets in Settings (a reference
// check, a candidate's update call, a contact's business development or update
// call): spoken or recorded, sorted into the boxes by the AI, saved as one note
// on the record, then back to the record's page, on its Activity, to see it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { AttendeePicker, JOINABLE } from "./AttendeePicker";
import { addTo, CallTranscript, END_FIRST, endThen, type SortedCall } from "./dictation/CallTranscript";
import { type CallWaits, type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import { CallItems, type CallAnswers, type CallList, callNote, useCallItems } from "./CallItems";
import { CallSaveTop, useSaveErrorInView } from "./CallSaveTop";
import { attendeesOf, callPartsOf, noCallParts, readCallDraft, RESTORED, shownAnswers } from "./callDraft";
import { useCallOutcome } from "./CallOutcome";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { useHoldPage } from "./keptPages";
import { TYPED } from "./typedHold";
import { useCallDraft } from "./useCallDraft";
import { useFieldSettings } from "./useFieldSettings";

type Subject = "candidate" | "contact";

export function CallNoteForm({ subjectType, subjectId, kind, list, label, saveLabel, keptLine, permissions }: {
  subjectType: Subject; subjectId: string;
  kind: Schemas["NoteKind"]; list: CallList;
  /** The form's name ("Reference check"). */
  label: string; saveLabel: string;
  /** The note's line when only a kept call is saved (nothing sorted from it: the AI off). */
  keptLine: string;
  permissions: Permission[];
}) {
  const queryClient = useQueryClient();
  const items = useCallItems(list);
  const { loaded } = useFieldSettings(); // the company's sections, not the built-in ones shown until they load
  // A whole call is a sensitive note with the salary (or fee) talk in it.
  const canKeep = permissions.includes("notes:create") && permissions.includes("notes.sensitive:read")
    && permissions.includes("candidates.compensation:read");
  // What was typed before the page was reloaded, until it is saved (1.145.0). A candidate's and a contact's update call differ.
  const page = `${subjectType}.${kind}`;
  const dictate = permissions.includes("dictations:create");
  // A client meeting or internal interview: who else joined, credited with it too (1.155.0).
  const joinable = JOINABLE.has(kind);
  const [start] = useState(() => {
    const d = readCallDraft(page, subjectId);
    const parts = d && callPartsOf(d, { keep: canKeep, dictate, sensitive: permissions.includes("notes.sensitive:read") });
    const joined = d && joinable ? attendeesOf(d) : [];
    return parts && (!noCallParts(parts) || joined.length > 0) ? { ...parts, attendees: joined } : null;
  });
  const [restored, setRestored] = useState(start !== null);
  const [answers, setAnswers] = useState<CallAnswers>(start?.answers ?? {});
  const [other, setOther] = useState(start?.other ?? "");
  const [spoken, setSpoken] = useState(start?.spoken ?? ""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(start?.call ?? null); // a recorded call, once ended
  const waits = useRef<CallWaits | null>(start?.waits ?? null); // its words in the call notes, to sort before saving
  useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  const [sensitive, setSensitive] = useState(start?.sensitive ?? false);
  const [attendees, setAttendees] = useState<string[]>(start?.attendees ?? []);
  // What was spoken and not sorted yet is kept with the other notes.
  const written = callNote(items, answers, [spoken.trim(), other.trim()].filter(Boolean).join("\n")) || (call?.keep ? keptLine : "");
  // How it ended, in one tap (a contact's or candidate's update call, a business development call; 1.195.0): kept through a reload too.
  const ended = useCallOutcome({ kind, text: written, initial: start?.outcome ?? null, initialDay: start?.remindOn ?? null });
  const parts = { answers: shownAnswers(answers, loaded ? items.map((i) => i.key) : null), other, spoken, sensitive, call, waits: null,
    outcome: ended.outcome, remindOn: ended.remindOn };
  const empty = noCallParts(parts) && attendees.length === 0; // a call's words waiting to be sorted are in the call notes (spoken)
  const forget = useCallDraft(page, subjectId, () => {
    const now = { ...parts, waits: waits.current }; // as the call notes told it, just before
    return noCallParts(now) && attendees.length === 0 ? null : { ...now, ...(attendees.length > 0 ? { attendees } : {}) };
  });
  // Brought back and not saved: the page is kept going elsewhere, as typing is (typedHold.ts).
  useHoldPage(restored && !empty ? TYPED : null);
  // Save pressed while the call is recorded: End is shown, lit red; once ended, the form saves by itself (1.126.0).
  const [ending, setEnding] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const saveNext = useRef(false);
  useEffect(() => {
    if (saveNext.current && busy === null) { saveNext.current = false; form.current?.requestSubmit(); }
  });
  const body = written || ended.label; // only an outcome tapped: its name is the note
  const sorted = (got: SortedCall) => {
    const byKey = new Map(got.sections.map((s) => [s.key, s.text]));
    setAnswers((a) => {
      const next = { ...a };
      for (const i of items) { const t = byKey.get(i.key); if (t) next[i.key] = addTo(next[i.key], t); }
      return next;
    });
    if (got.other.trim()) setOther((o) => addTo(o, got.other));
  };
  const save = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/notes", {
      body: { subjectType, subjectId, kind, body, sensitive, ...(call?.keep ? { transcript: call.text } : {}),
        ...(joinable && attendees.length > 0 ? { attendees } : {}),
        ...(ended.outcome ? { outcome: ended.outcome } : {}), ...(ended.reminders.length > 0 ? { reminders: ended.reminders } : {}) },
    })),
    onSuccess: async () => {
      forget(); // saved: not brought back
      setRestored(false);
      setCall(null); // nothing left unsaved: the page is not held
      await queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      await queryClient.invalidateQueries({ queryKey: activityKey(subjectType, subjectId) });
      if (joinable) await queryClient.invalidateQueries({ queryKey: ["reports"] }); // the dashboards of who joined
      if (ended.reminders.length > 0) await queryClient.invalidateQueries({ queryKey: ["tasks"] }); // Call back's reminder
      window.location.hash = `#/${subjectType === "candidate" ? "candidates" : "contacts"}/${subjectId}?tab=activity`;
    },
  });
  const errorAt = useSaveErrorInView(save.error); // a failed save pressed at the top: its reason comes into view
  if (!permissions.includes("notes:create")) return <p className="muted">Your role may not write notes.</p>;
  const saveOff = save.isPending || ending || (busy === END_FIRST ? false : !body || busy !== null);
  const waitNote = ending ? endThen(canKeep) : busy !== END_FIRST && busy;
  return (
    <form ref={form} className="panel form-grid" aria-label={label} onSubmit={(e) => {
      e.preventDefault();
      if (busy === END_FIRST) setEnding(true); // the call ends first, then saves
      else if (!busy && body) save.mutate();
    }}>
      <CallSaveTop label={saveLabel} disabled={saveOff} />
      {restored && !empty && <p className="muted small full" role="status">{RESTORED}</p>}
      {joinable && <AttendeePicker subjectType={subjectType} subjectId={subjectId} value={attendees} onChange={setAttendees} sensitive={sensitive} />}
      {dictate && (
        <CallTranscript value={spoken} onValue={setSpoken} dictate onSorted={sorted}
          sections={items.map((i) => ({ key: i.key, label: i.label }))}
          call={call} onCall={setCall} canKeep={canKeep} onBusy={setBusy} waits={start?.waits} onWaits={(w) => { waits.current = w; }}
          endNow={ending} onEndedNow={(ready) => { setEnding(false); saveNext.current = ready; }} />
      )}
      <CallItems list={list} answers={answers} onChange={setAnswers} />
      <Field label="Other notes">
        <KeepCaretTextarea rows={4} value={other} onValue={setOther} />
      </Field>
      {permissions.includes("notes.sensitive:read") && (
        <label className="row full"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
      )}
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <div className="row full">
        <button type="submit" disabled={saveOff}>{saveLabel}</button>
        {ending ? <span className="muted small" role="status">{waitNote}</span>
          : waitNote && <span className="muted small">{waitNote}</span>}
      </div>
      <div ref={errorAt} className="full"><ErrorMessage error={save.error} /></div>
    </form>
  );
}
