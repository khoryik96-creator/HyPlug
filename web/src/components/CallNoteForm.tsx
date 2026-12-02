// A call written up in the sections a company sets in Settings (a reference
// check, a contact's business development or update call): spoken or
// recorded, sorted into the boxes by the AI, saved as one note on the record.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { addTo, CallTranscript, type SortedCall } from "./dictation/CallTranscript";
import { type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import { CallItems, type CallAnswers, type CallList, callNote, useCallItems } from "./CallItems";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { useHoldPage } from "./keptPages";

type Subject = "candidate" | "contact";

export function CallNoteForm({ subjectType, subjectId, subjectName, kind, list, label, saveLabel, keptLine, permissions }: {
  subjectType: Subject; subjectId: string; subjectName: string;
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
  const [saved, setSaved] = useState(false);
  // What was spoken and not sorted yet is kept with the other notes.
  const body = callNote(items, answers, [spoken.trim(), other.trim()].filter(Boolean).join("\n")) || (call?.keep ? keptLine : "");
  const sorted = (got: SortedCall) => {
    setSaved(false);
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
      setAnswers({});
      setOther("");
      setSpoken("");
      setCall(null);
      setSensitive(false);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      await queryClient.invalidateQueries({ queryKey: activityKey(subjectType, subjectId) });
    },
  });
  if (!permissions.includes("notes:create")) return <p className="muted">Your role may not write notes.</p>;
  return (
    <form className="panel form-grid" aria-label={label} onSubmit={(e) => { e.preventDefault(); if (!busy) save.mutate(); }}>
      {permissions.includes("dictations:create") && (
        <CallTranscript value={spoken} onValue={(v) => { setSaved(false); setSpoken(v); }} dictate onSorted={sorted}
          sections={items.map((i) => ({ key: i.key, label: i.label }))}
          call={call} onCall={(c) => { setSaved(false); setCall(c); }} canKeep={canKeep} onBusy={setBusy} />
      )}
      <CallItems list={list} answers={answers} onChange={(a) => { setSaved(false); setAnswers(a); }} />
      <Field label="Other notes">
        <textarea rows={4} value={other} onChange={(e) => { setSaved(false); setOther(e.target.value); }} />
      </Field>
      {permissions.includes("notes.sensitive:read") && (
        <label className="row full"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
      )}
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <div className="row full">
        <button type="submit" disabled={save.isPending || !body || busy !== null}>{saveLabel}</button>
        {busy && <span className="muted small">{busy}</span>}
        {saved && <span role="status" className="muted">Saved to {subjectName}&apos;s notes.</span>}
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}
