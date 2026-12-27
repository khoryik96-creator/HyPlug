// The Notes tab beside a CV: the notes and calls on them, the latest first,
// each opened in its place to be read in full, changed or deleted, as on
// their profile.
import { Fragment, useRef, useState } from "react";

import type { Permission } from "../../api/client";
import { callPartsOf } from "../../components/callParts";
import { startTab } from "../../components/CallTabs";
import { ErrorMessage } from "../../components/ErrorMessage";
import { noteActions } from "../../components/noteActions";
import { NoteEdit } from "../../components/NoteEdit";
import { CallReader, CallRow, NoteReader, NoteRow } from "../../components/TimelineParts";
import { myUserId } from "../../components/AttendeePicker";
import { useCandidateCalls } from "../../components/useCandidateCalls";
import { useNotesOf } from "../../components/useNotesOf";
import "../../components/activity.css";

export function SideNotes({ candidateId, permissions, mayClose }: { candidateId: string; permissions: Permission[]; mayClose: (part: Element | null) => boolean }) {
  const [me] = useState(myUserId);
  const [open, setOpen] = useState("");
  const [editing, setEditing] = useState(false);
  const notes = useNotesOf("candidate", candidateId, permissions);
  const calls = useCandidateCalls(candidateId); // the salary given on each, and its full call
  const all = notes.data?.items ?? [];
  const { parts, under, alone } = callPartsOf(calls.data, all, permissions.includes("candidates.compensation:read"));
  const rows = [
    ...all.filter((n) => !under.has(n.id)).map((note) => ({ id: note.id, at: note.createdAt, note, call: undefined })),
    ...alone.map((call) => ({ id: call.id, at: call.createdAt, note: undefined, call })), // a call with only a salary given on it
  ].sort((x, y) => y.at.localeCompare(x.at));
  const list = useRef<HTMLUListElement>(null);
  const flip = (id: string) => {
    if (!mayClose(list.current)) return; // another note, or this one folded, while it is being changed
    setOpen(open === id ? "" : id);
    setEditing(false);
  };
  const hidden = notes.data?.hiddenSensitive ?? 0;
  return (
    <>
      <ErrorMessage error={notes.error} />
      {rows.length === 0 && !notes.error && <p className="cvs-more">{notes.data ? "No notes yet: write the first below." : "Loading…"}</p>}
      {rows.length > 0 && (
        <ul ref={list} className="cvs-notes activity" aria-label="Notes and calls">
          {rows.map(({ id, note, call }) => (
            <Fragment key={id}>
              {note && <NoteRow note={note} chosen={id === open} linked={false} withFullCall={!!parts.get(id)?.transcript} onChoose={() => { flip(id); }} />}
              {call && <CallRow call={call} chosen={id === open} onChoose={() => { flip(id); }} />}
              {id === open && (
                <li className="cvs-note-open">
                  {call && <CallReader call={call} />}
                  {note && <NoteReader note={note} permissions={permissions} filesOpen={permissions.includes("documents:read")} call={parts.get(id)} tab={startTab(parts.get(id), note.body)}
                    editor={editing ? <NoteEdit note={note} permissions={permissions} onDone={() => { setEditing(false); }} /> : undefined}
                    actions={noteActions({ note, me, permissions, editing, onEdit: () => { setEditing(true); }, onDeleted: () => { setOpen(""); setEditing(false); } })} />}
                </li>
              )}
            </Fragment>
          ))}
        </ul>
      )}
      {hidden > 0 && <p className="cvs-more">🔒 {hidden === 1 ? "1 sensitive note is" : `${String(hidden)} sensitive notes are`} hidden for your role.</p>}
    </>
  );
}
