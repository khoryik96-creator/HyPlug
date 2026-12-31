import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { lastContactsKey, notesKey } from "../api/keys";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
import { callNames } from "./dictation/callNames";
import { DictationTextarea } from "./dictation/Dictate";
import { RecordCallButton, RecordingBar } from "./dictation/RecordCall";
import { canRecordCall, useCallRecording } from "./dictation/useCallRecording";
import { useSpokenNote } from "./dictation/useSpokenNote";
import { CALL_TEXT_LIMIT, NOTHING_HEARD } from "./dictation/CallTranscript";
import { useHoldPage } from "./keptPages";
import { useMentionPicker } from "./MentionPicker";
import { listenBoth, useDateShortcut } from "./DateShortcut";
import { useCallOutcome } from "./CallOutcome";
import { notificationsKey } from "./Notifications";
import { MAX_REMINDERS } from "./noteDates";

type Subject = Schemas["NoteSubjectType"];

/**
 * Add a note: typed, or said aloud (the 🎤) and written by the AI as short
 * notes (Undo puts back the words as said); Record call records a call, both
 * sides, into the note, which is then kept as a call. Typing @ tags a
 * teammate: they are told in their bell when the note is saved. Typing /date
 * picks a day to be reminded of the note (1.131.0). No Kind to choose (the
 * owner found it not needed): a note is a note, a recorded one a call, and the
 * calls with their sections are written on their own pages.
 */
export function NoteForm({ subjectType, subjectId, name, canSensitive, canSpeak, compact = false, onDraft, onAdded }: {
  subjectType: Subject; subjectId: string; canSensitive: boolean; canSpeak: boolean;
  /** What it is called, where its page is not open: written so when it is said. */
  name?: string;
  /** One line that grows once used, beside a CV: no call is recorded there. */
  compact?: boolean;
  /** Whether it holds words not saved yet, each time that changes. */
  onDraft?: (typed: boolean) => void;
  /** The note once saved. */
  onAdded?: (note: Schemas["Note"]) => void;
}) {
  const queryClient = useQueryClient();
  // A call's words came into the note (Record call, or the companion's shortcut): it is kept as a call. Not the
  // press itself: a recording refused or that heard nothing leaves a note a note (it would count as a call).
  const [heard, setHeard] = useState(false);
  const kind: Schemas["NoteKind"] = heard ? "call" : "general";
  const [body, setBody] = useState("");
  const [sensitive, setSensitive] = useState(false);
  const spoken = useSpokenNote(body, setBody);
  const latest = useRef(body); // the note as it is (a call's minutes come in between renders)
  // As the note is shown, never after: Record call pressed the moment written notes land
  // (a slow computer runs effects later) began its call where the notes were before them.
  useLayoutEffect(() => { latest.current = body; });
  const callFrom = useRef(0); // where a recorded call's words begin in the note
  const [callSays, setCallSays] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false); // a call recorded into the note, not saved yet
  useHoldPage(recorded && body.trim() ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  const names = () => callNames(queryClient, { type: subjectType, id: subjectId, name });
  const rec = useCallRecording((text) => {
    if (text.trim()) setHeard(true);
    const next = latest.current.trim() ? `${latest.current.trim()} ${text}` : text;
    latest.current = next;
    setBody(next);
    if (next.length < CALL_TEXT_LIMIT) return false;
    setCallSays("The note is as long as it may be: the recording ended here.");
    return true;
  }, () => {
    if (!latest.current.slice(callFrom.current).trim()) { setCallSays(NOTHING_HEARD); return; }
    spoken.tidy(latest.current, callFrom.current, latest.current.length);
  }, {
    // The companion's shortcut records a call here too, as Record call.
    offered: canSpeak && !compact && !spoken.tidying && canRecordCall(),
    before: () => {
      callFrom.current = latest.current.trim().length; setCallSays(null); setRecorded(true);
    },
  }, names);
  const recording = rec.state === "recording" || rec.state === "finishing";
  const busy = spoken.tidying || recording;
  const tags = useMentionPicker({ subjectType, subjectId, value: body, onValue: setBody, sensitive });
  const dates = useDateShortcut({ value: body, onValue: setBody });
  const ended = useCallOutcome(); // a call's or screening's outcome (1.195.0)
  const reminders = [...new Set([...dates.reminders, ...ended.reminders])]; // /date's days and Call back's
  const blocked = tags.cannotReadIt.length > 0 || reminders.length > MAX_REMINDERS; // a sensitive note tagging someone who may not read it
  const boxProps = listenBoth(tags.boxProps, dates.boxProps); // both the @ list and /date listen to the note's box
  const save = useMutation({
    mutationFn: async ({ reminders }: { reminders?: string[] }) => {
      const mentions = tags.tagged.map((t) => t.id);
      return unwrap(await api.POST("/v1/notes", { body: { subjectType, subjectId, kind, body: body.trim() ? body : ended.label, sensitive,
        ...(mentions.length > 0 && { mentions }), ...(reminders && { reminders }), ...(ended.outcome && { outcome: ended.outcome }) } }));
    },
    onSuccess: (note, sent) => {
      onAdded?.(note);
      setBody("");
      setHeard(false); // the next note is a note again, a call only when one is recorded into it
      setSensitive(false);
      setRecorded(false);
      spoken.reset();
      ended.reset();
      void queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      void queryClient.invalidateQueries({ queryKey: lastContactsKey() }); // beside it in a list
      if (sent.reminders?.length) { // its reminders: in your tasks, and today's in the bell
        void queryClient.invalidateQueries({ queryKey: ["tasks"] });
        void queryClient.invalidateQueries({ queryKey: notificationsKey });
      }
    },
  });
  // A second press before the button is drawn off adds nothing: one note, one call (1.253.18).
  const adding = useRef(false);
  useEffect(() => { if (!save.isPending) adding.current = false; });
  const typed = body.trim() !== "";
  const told = useRef(onDraft);
  useEffect(() => { told.current = onDraft; });
  useEffect(() => { told.current?.(typed); }, [typed]);
  const errors = fieldErrors(save.error);
  return (
    <form className={compact ? `form-grid note-line${typed ? " typed" : ""}` : "form-grid"} aria-label="Add a note" onSubmit={(e) => {
      e.preventDefault();
      if (adding.current || busy || blocked || !(body.trim() || ended.outcome)) return;
      adding.current = true;
      save.mutate(reminders.length > 0 ? { reminders } : {});
    }}>
      <div className="full">
        {recording && <RecordingBar state={rec.state} seconds={rec.seconds} left={rec.left} lost={rec.lost} onEnd={rec.end} onStopWaiting={rec.stopWaiting} />}
        <div className="mention-box">
          <Field label="Note" error={errors.body}>
            <DictationTextarea required={!ended.outcome} rows={recording ? 7 : compact && !typed ? 1 : 3} value={body} onValue={setBody} readOnly={busy}
              placeholder={compact ? "Write a note" : dates.offered ? "Type @ to tag a teammate, /date for a reminder" : "Type @ to tag a teammate"} {...boxProps}
              dictate={canSpeak && !recording} what="the note" names={names} onDictated={(v, said) => { spoken.tidy(v, said.from, said.to); }} />
          </Field>
          {tags.list}
          {dates.panel}
        </div>
        {dates.said}
        {errors.reminders && <p className="error small" role="alert">{errors.reminders}</p>}
        {errors.outcome && <p className="error small" role="alert">{errors.outcome}</p>}
        {tags.tagged.length > 0 && (
          <p className="muted small mention-who">Tagged: {tags.tagged.map((t) => t.name).join(", ")}. They are told in their bell once the note is added.</p>
        )}
        {blocked && (
          <p className="warning small" role="alert">
            {tags.cannotReadIt.map((t) => t.name).join(", ")} cannot read sensitive notes: untick Sensitive or take the tag out.
          </p>
        )}
        {errors.mentions && <p className="error small" role="alert">{errors.mentions}</p>}
        {spoken.bar}
        {rec.error && <p className="warning small" role="alert">{rec.error} <button type="button" className="link" onClick={rec.clearError}>OK</button></p>}
        {callSays && <p className="warning small" role="alert">{callSays} <button type="button" className="link" onClick={() => { setCallSays(null); }}>OK</button></p>}
      </div>
      <div className="row full note-actions">
        <button type="submit" disabled={save.isPending || busy || blocked}>{compact ? "Save" : "Add note"}</button>
        {canSensitive && (!compact || typed) && (
          <label className="row">
            <input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive (only roles that see salaries)
          </label>
        )}
        {canSpeak && !compact && !busy && canRecordCall() && (
          <RecordCallButton starting={rec.state === "starting"} onStart={(withCallSound) => {
            callFrom.current = latest.current.trim().length; setCallSays(null); setRecorded(true); void rec.start(withCallSound);
          }} />
        )}
      </div>
      {Object.keys(errors).length === 0 && <div className="full"><ErrorMessage error={save.error} /></div>}
    </form>
  );
}
