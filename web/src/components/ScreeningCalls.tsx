// A candidate's screening calls, latest first (open), the others folded: when,
// by whom, what was said (the call's note, as questions and answers) and the
// salary given on that call. For who sees salaries, the update calls a salary
// was given on are among them, by their own name (1.257.0), so what they were
// paid and wanted reads as one history. Shown at the top of Notes and activity.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Note, type Permission, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { myUserId } from "./AttendeePicker";
import { CallQA } from "./callLines";
import { editedLine, mayEdit, refusedTip } from "./noteEditing";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";
import { formatDay } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { listedCalls, useCandidateCalls } from "./useCandidateCalls";

export function ScreeningCalls({ candidateId, permissions, onEdit }: { candidateId: string; permissions: Permission[];
  /** Opens a call's note to edit (1.156.0), in the reader of Notes and activity below. */
  onEdit?: (note: Note) => void }) {
  const [me] = useState(myUserId);
  const seesSalary = permissions.includes("candidates.compensation:read");
  const calls = useCandidateCalls(candidateId);
  const notes = useQuery({
    queryKey: notesKey("candidate", candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType: "candidate", subjectId: candidateId } } })),
    enabled: permissions.includes("notes:read"),
  });
  const noteOf = (id: string | null) => (id ? notes.data?.items.find((n) => n.id === id) : undefined);
  const list = listedCalls(calls.data, seesSalary);
  const updates = list.some((c) => c.kind === "update_call"), screenings = list.some((c) => c.kind !== "update_call");
  const heading = !updates ? "Screening calls" : screenings ? "Screening calls and salary updates" : "Salary updates";
  return (
    <section className="panel screening-calls" aria-label={heading}>
      <h3>{heading} {list.length > 0 && <span className="muted small">({list.length})</span>}</h3>
      <ErrorMessage error={calls.error} />
      {calls.data && list.length === 0 && <p className="muted">No call logged yet.</p>}
      <ol className="call-list">
        {list.map((c, i) => {
          const note = noteOf(c.noteId);
          return (
            <li key={c.id} className={i === 0 ? "latest" : undefined} aria-label={i === 0 ? "Latest call" : undefined}>
              <details open={i === 0}>
                <summary>
                  <strong>{formatDay(c.calledOn)}</strong>
                  {updates && <span> · {c.kind === "update_call" ? "Update call" : "Screening call"}</span>}
                  <span className="muted"> · {c.calledByName ?? "someone no longer here"}</span>
                  {i === 0 && <span className="badge interview">Latest</span>}
                  {c.salaryRecorded && <span className="badge placed">Salary updated</span>}
                  {note?.sensitive && <span className="muted small"> · 🔒 sensitive</span>}
                </summary>
                {note && <CallEditLine note={note} me={me} permissions={permissions} onEdit={onEdit} />}
                {note ? <CallQA body={note.body} mentions={note.mentions} />
                  : <p className="muted small">{c.noteId ? "The note is hidden for your role." : "No notes were written on this call."}</p>}
                {seesSalary && c.salarySnapshot && <ScreeningSalarySnapshot value={c.salarySnapshot} />}
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Under a call: when its notes were edited, and "Edit the call's notes" (1.156.0). Their own call in a role
 * without Edit notes says so plainly, naming the permission in Roles & access, instead (it opened an editor
 * that said Loading… for ever).
 */
function CallEditLine({ note, me, permissions, onEdit }: { note: Note; me: string | null; permissions: Permission[]; onEdit?: (note: Note) => void }) {
  const may = onEdit !== undefined && mayEdit(note, me, permissions);
  const refused = onEdit ? refusedTip("edit", note, me, permissions) : null;
  const edited = editedLine(note);
  if (!edited && !may && !refused) return null;
  return (
    <p className="muted small call-edited">
      {edited}
      {may && <button type="button" className="link" onClick={() => { onEdit(note); }}>Edit the call&apos;s notes</button>}
      {refused && <span className="call-edit-refused">{refused}</span>}
    </p>
  );
}
