// The Notes tab beside a list: the notes and calls on the one open, the latest
// first, each opened in its place to be read in full, changed or deleted, as
// on its own page.
import { Fragment, useRef, useState } from "react";

import type { Permission, Schemas } from "../../../api/client";
import { callPartsOf } from "../../callParts";
import { startTab } from "../../CallTabs";
import { ErrorMessage } from "../../ErrorMessage";
import { noteActions } from "../../noteActions";
import { NoteEdit } from "../../NoteEdit";
import { CallReader, CallRow, NoteReader, NoteRow } from "../../TimelineParts";
import { myUserId } from "../../AttendeePicker";
import { useCandidateCalls } from "../../useCandidateCalls";
import { useNotesOf } from "../../useNotesOf";
import "../../activity.css";

export function SideNotes({ kind, id: subjectId, permissions, mayClose }: { kind: Schemas["NoteSubjectType"]; id: string; permissions: Permission[]; mayClose: (part: Element | null) => boolean }) {
  const [me] = useState(myUserId);
  const [open, setOpen] = useState("");
  const [editing, setEditing] = useState(false);
  const [reply, setReply] = useState(""); // being written, to the one open
  const notes = useNotesOf(kind, subjectId, permissions);
  const calls = useCandidateCalls(subjectId, kind === "candidate"); // the salary given on each, and its full call
  const all = notes.data?.items ?? [];
  const { parts, under, alone } = callPartsOf(calls.data, all, permissions.includes("candidates.compensation:read"));
  const rows = [
    ...all.filter((n) => !under.has(n.id)).map((note) => ({ id: note.id, at: note.createdAt, note, call: undefined })),
    ...alone.map((call) => ({ id: call.id, at: call.createdAt, note: undefined, call })), // a call with only a salary given on it
  ].sort((x, y) => y.at.localeCompare(x.at));
  const list = useRef<HTMLUListElement>(null);
  const flip = (id: string) => {
    if (!mayClose(list.current)) return; // another note, or this one folded, while it is being changed or replied to
    setOpen(open === id ? "" : id);
    setEditing(false);
    setReply("");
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
              {note && <NoteRow note={note} chosen={id === open} linked={false} full={parts.get(id)?.transcript} onChoose={() => { flip(id); }} />}
              {call && <CallRow call={call} chosen={id === open} onChoose={() => { flip(id); }} />}
              {id === open && (
                <li className="cvs-note-open">
                  {call && <CallReader call={call} />}
                  {note && <NoteReader note={note} permissions={permissions} filesOpen={permissions.includes("documents:read")} call={parts.get(id)} tab={startTab(parts.get(id), note.body)}
                    replying={{ draft: reply, onDraft: setReply }}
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
