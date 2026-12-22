import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { keysOf, NOTE_KIND } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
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

/** Questions to start a screening note with; edit them freely. */
export const SCREENING_TEMPLATE = [
  "Current role and reason for leaving:",
  "Notice period and availability:",
  "Current and expected salary:",
  "Work authorization:",
  "Key skills for this role:",
  "Concerns:",
].join("\n");

/** Kinds written on their own page (the calls with their sections) or kept by a call: not offered here. */
const ON_THEIR_OWN_PAGE = new Set<Schemas["NoteKind"]>(["transcript", "bd_call", "update_call", "internal_interview", "client_meeting"]);

/**
 * Add a note: typed, or said aloud (the 🎤) and written by the AI as short
 * notes (Undo puts back the words as said); a call (kind Call) can be
 * recorded, both sides, into the note and written the same way. Typing @
 * tags a teammate: they are told in their bell when the note is saved.
 * Typing /date picks a day to be reminded of the note (1.131.0).
 */
export function NoteForm({ subjectType, subjectId, canSensitive, canSpeak }: { subjectType: Subject; subjectId: string; canSensitive: boolean; canSpeak: boolean }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Schemas["NoteKind"]>("general");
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
  const rec = useCallRecording((text) => {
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
    // The companion's shortcut records a call here too, as Record call (the note's kind set to Call).
    offered: canSpeak && !spoken.tidying && canRecordCall(),
    before: () => {
      setKind("call"); callFrom.current = latest.current.trim().length; setCallSays(null); setRecorded(true);
    },
  });
  const recording = rec.state === "recording" || rec.state === "finishing";
  const busy = spoken.tidying || recording;
  const tags = useMentionPicker({ subjectType, subjectId, value: body, onValue: setBody, sensitive });
  const dates = useDateShortcut({ value: body, onValue: setBody });
  const ended = useCallOutcome({ kind, text: body }); // a call's or screening's outcome, in one tap (1.195.0)
  const reminders = [...new Set([...dates.reminders, ...ended.reminders])]; // /date's days and Call back's
  const blocked = tags.cannotReadIt.length > 0 || reminders.length > MAX_REMINDERS; // a sensitive note tagging someone who may not read it
  const boxProps = listenBoth(tags.boxProps, dates.boxProps); // both the @ list and /date listen to the note's box
  const save = useMutation({
    mutationFn: async ({ reminders }: { reminders?: string[] }) => {
      const mentions = tags.tagged.map((t) => t.id);
      return unwrap(await api.POST("/v1/notes", { body: { subjectType, subjectId, kind, body: body.trim() ? body : ended.label, sensitive,
        ...(mentions.length > 0 && { mentions }), ...(reminders && { reminders }), ...(ended.outcome && { outcome: ended.outcome }) } }));
    },
    onSuccess: (_note, sent) => {
      setBody("");
      setSensitive(false);
      setRecorded(false);
      spoken.reset();
      ended.reset();
      void queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      if (sent.reminders?.length) { // its reminders: in your tasks, and today's in the bell
        void queryClient.invalidateQueries({ queryKey: ["tasks"] });
        void queryClient.invalidateQueries({ queryKey: notificationsKey });
      }
    },
  });
  // A second press before the button is drawn off adds nothing: one note, one call (1.253.18).
  const adding = useRef(false);
  useEffect(() => { if (!save.isPending) adding.current = false; });
  const errors = fieldErrors(save.error);
  return (
    <form className="form-grid" aria-label="Add a note" onSubmit={(e) => {
      e.preventDefault();
      if (adding.current || busy || blocked || !(body.trim() || ended.outcome)) return;
      adding.current = true;
      save.mutate(reminders.length > 0 ? { reminders } : {});
    }}>
      <Field label="Kind">
        <select value={kind} disabled={busy} onChange={(e) => {
          const k = e.target.value as Schemas["NoteKind"];
          setKind(k);
          if (k === "screening" && body.trim() === "") setBody(SCREENING_TEMPLATE);
        }}>
          {/* A full call is kept from a recorded call, never written here. */}
          {keysOf(NOTE_KIND).filter((k) => !ON_THEIR_OWN_PAGE.has(k)).map((k) => <option key={k} value={k}>{NOTE_KIND[k]}</option>)}
        </select>
      </Field>
      <div className="full">
        {recording && <RecordingBar state={rec.state} seconds={rec.seconds} waiting={rec.waiting} lost={rec.lost} onEnd={rec.end} onStopWaiting={rec.stopWaiting} />}
        <div className="mention-box">
          <Field label="Note" error={errors.body}>
            <DictationTextarea required={!ended.outcome} rows={kind === "screening" || recording ? 7 : 3} value={body} onValue={setBody} readOnly={busy}
              placeholder={dates.offered ? "Type @ to tag a teammate, /date for a reminder" : "Type @ to tag a teammate"} {...boxProps}
              dictate={canSpeak && !recording} what="the note" onDictated={(v, said) => { spoken.tidy(v, said.from, said.to); }} />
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
        <button type="submit" disabled={save.isPending || busy || blocked}>Add note</button>
        {canSensitive && (
          <label className="row">
            <input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive (only roles that see salaries)
          </label>
        )}
        {canSpeak && kind === "call" && !busy && canRecordCall() && (
          <RecordCallButton starting={rec.state === "starting"} onStart={(withCallSound) => {
            callFrom.current = latest.current.trim().length; setCallSays(null); setRecorded(true); void rec.start(withCallSound);
          }} />
        )}
      </div>
      {Object.keys(errors).length === 0 && <div className="full"><ErrorMessage error={save.error} /></div>}
    </form>
  );
}
