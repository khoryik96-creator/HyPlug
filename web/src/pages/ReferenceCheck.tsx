import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, unwrap } from "../api/client";
import { activityKey, candidateKey, notesKey } from "../api/keys";
import { addTo, CallTranscript, type SortedCall } from "../components/dictation/CallTranscript";
import { type KeptCall, KeptCallBox } from "../components/dictation/RecordCall";
import { CallItems, type CallAnswers, callNote, useCallItems } from "../components/CallItems";
import { ErrorMessage } from "../components/ErrorMessage";
import { Field } from "../components/Field";
import { candidateShowsSalary } from "../api/salaryShown";
import { useHoldPage } from "../components/keptPages";
import { useTabName } from "../components/openRecords";

/** A reference check: the questions set in Settings > Reference check, saved as a note on the candidate. */
export function ReferenceCheck({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const candidate = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    refetchOnWindowFocus: (q) => !candidateShowsSalary(q.state.data),
  });
  useTabName(`#/candidates/${candidateId}`, candidate.data?.fullName); // opened here first, its tab is named too
  const items = useCallItems("reference_check");
  const [answers, setAnswers] = useState<CallAnswers>({});
  const [other, setOther] = useState("");
  const [spoken, setSpoken] = useState(""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(null); // a recorded call, once ended
  useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  // A whole call is a sensitive note with the salary talk in it.
  const canKeep = permissions.includes("notes:create") && permissions.includes("notes.sensitive:read")
    && permissions.includes("candidates.compensation:read");
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  const [sensitive, setSensitive] = useState(false);
  const [saved, setSaved] = useState(false);
  // What was spoken and not sorted yet is kept with the other notes.
  // A kept call with nothing sorted from it (the AI off) is still saved, with a line saying so.
  const body = callNote(items, answers, [spoken.trim(), other.trim()].filter(Boolean).join("\n"))
    || (call?.keep ? "Reference call: the whole call is kept as a sensitive note." : "");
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
      body: { subjectType: "candidate", subjectId: candidateId, kind: "reference", body, sensitive, ...(call?.keep ? { transcript: call.text } : {}) },
    })),
    onSuccess: async () => {
      setAnswers({});
      setOther("");
      setSpoken("");
      setCall(null);
      setSensitive(false);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidateId) });
      await queryClient.invalidateQueries({ queryKey: activityKey("candidate", candidateId) });
    },
  });
  const c = candidate.data;
  if (!c) return candidate.error ? <ErrorMessage error={candidate.error} /> : <p className="muted">Loading…</p>;
  return (
    <main className="roomy">
      <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
      <h2>Reference check: {c.fullName}</h2>
      {!permissions.includes("notes:create") ? <p className="muted">Your role may not write notes.</p> : (
        <form className="panel form-grid" aria-label="Reference check" onSubmit={(e) => { e.preventDefault(); if (!busy) save.mutate(); }}>
          {permissions.includes("dictations:create") && (
            <CallTranscript value={spoken} onValue={(v) => { setSaved(false); setSpoken(v); }} dictate onSorted={sorted}
              sections={items.map((i) => ({ key: i.key, label: i.label }))}
              call={call} onCall={(c) => { setSaved(false); setCall(c); }} canKeep={canKeep} onBusy={setBusy} />
          )}
          <CallItems list="reference_check" answers={answers} onChange={(a) => { setSaved(false); setAnswers(a); }} />
          <Field label="Other notes">
            <textarea rows={4} value={other} onChange={(e) => { setSaved(false); setOther(e.target.value); }} />
          </Field>
          {permissions.includes("notes.sensitive:read") && (
            <label className="row full"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
          )}
          {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
          <div className="row full">
            <button type="submit" disabled={save.isPending || !body || busy !== null}>Save the reference check</button>
            {busy && <span className="muted small">{busy}</span>}
            {saved && <span role="status" className="muted">Saved to {c.fullName}&apos;s notes.</span>}
          </div>
          <ErrorMessage error={save.error} />
        </form>
      )}
    </main>
  );
}
