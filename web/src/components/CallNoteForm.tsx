// A call written up in the sections a company sets in Settings (a reference
// check, a candidate's update call, a contact's business development or update
// call): spoken or recorded, sorted into the boxes by the AI, saved as one note
// on the record, then back to the record's page, on its Activity, to see it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { addTo, CallTranscript, END_FIRST, type SortedCall } from "./dictation/CallTranscript";
import { type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import { CallItems, type CallAnswers, type CallList, callNote, useCallItems } from "./CallItems";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { useHoldPage } from "./keptPages";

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
  const [answers, setAnswers] = useState<CallAnswers>({});
  const [other, setOther] = useState("");
  const [spoken, setSpoken] = useState(""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(null); // a recorded call, once ended
  useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  // A whole call is a sensitive note with the salary (or fee) talk in it.
  const canKeep = permissions.includes("notes:create") && permissions.includes("notes.sensitive:read")
    && permissions.includes("candidates.compensation:read");
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  const [sensitive, setSensitive] = useState(false);
  // Save pressed while the call is recorded: End is shown, lit red; once ended, the form saves by itself (1.126.0).
  const [ending, setEnding] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const saveNext = useRef(false);
  useEffect(() => {
    if (saveNext.current && busy === null) { saveNext.current = false; form.current?.requestSubmit(); }
  });
  // What was spoken and not sorted yet is kept with the other notes.
  const body = callNote(items, answers, [spoken.trim(), other.trim()].filter(Boolean).join("\n")) || (call?.keep ? keptLine : "");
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
      body: { subjectType, subjectId, kind, body, sensitive, ...(call?.keep ? { transcript: call.text } : {}) },
    })),
    onSuccess: async () => {
      setCall(null); // nothing left unsaved: the page is not held
      await queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      await queryClient.invalidateQueries({ queryKey: activityKey(subjectType, subjectId) });
      window.location.hash = `#/${subjectType === "candidate" ? "candidates" : "contacts"}/${subjectId}?tab=activity`;
    },
  });
  if (!permissions.includes("notes:create")) return <p className="muted">Your role may not write notes.</p>;
  return (
    <form ref={form} className="panel form-grid" aria-label={label} onSubmit={(e) => {
      e.preventDefault();
      if (busy === END_FIRST) setEnding(true); // the call ends first, then saves
      else if (!busy && body) save.mutate();
    }}>
      {permissions.includes("dictations:create") && (
        <CallTranscript value={spoken} onValue={setSpoken} dictate onSorted={sorted}
          sections={items.map((i) => ({ key: i.key, label: i.label }))}
          call={call} onCall={setCall} canKeep={canKeep} onBusy={setBusy}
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
        <button type="submit" disabled={save.isPending || ending || (busy === END_FIRST ? false : !body || busy !== null)}>{saveLabel}</button>
        {ending ? <span className="muted small" role="status">End the call above: it then saves by itself.</span>
          : busy && busy !== END_FIRST && <span className="muted small">{busy}</span>}
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}
