// Who joined a saved client meeting or internal interview (1.155.0), with a
// way for its writer (or an owner or admin) to change it: whoever is added
// is told in their bell and credited with it on their dashboard, whoever is
// taken off no longer is.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { activityKey, jobBriefsKey, notesKey } from "../api/keys";
import { AttendeePicker, withNames } from "./AttendeePicker";
import { ErrorMessage } from "./ErrorMessage";

export function NoteAttendees({ note }: { note: Schemas["Note"] }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<string[] | null>(null);
  const save = useMutation({
    mutationFn: async (ids: string[]) => unwrap(await api.PUT("/v1/notes/{noteId}/attendees", {
      params: { path: { noteId: note.id } }, body: { attendees: ids },
    })),
    onSuccess: async () => {
      setEditing(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: notesKey(note.subjectType, note.subjectId) }),
        client.invalidateQueries({ queryKey: activityKey(note.subjectType, note.subjectId) }),
        client.invalidateQueries({ queryKey: ["reports"] }), // the credit moves on the dashboards
        ...(note.jobBrief ? [client.invalidateQueries({ queryKey: jobBriefsKey() })] : []), // said on the jobs' Job brief tabs too
      ]);
    },
  });
  if (editing === null) {
    return (
      <p className="activity-reader-with">
        {note.attendees.length > 0 ? withNames(note.attendees) : <span className="muted">No colleagues joined</span>}
        <button type="button" className="link" onClick={() => { save.reset(); setEditing(note.attendees.map((a) => a.id)); }}>
          {note.attendees.length > 0 ? "Change colleagues who joined" : "Add colleagues who joined"}
        </button>
      </p>
    );
  }
  return (
    <div className="attendees-edit">
      <AttendeePicker subjectType={note.subjectType} subjectId={note.subjectId} value={editing} onChange={setEditing}
        sensitive={note.sensitive} writerId={note.authorId} known={note.attendees} />
      <div className="row">
        <button type="button" aria-label="Save colleagues who joined" disabled={save.isPending} onClick={() => { save.mutate(editing); }}>Save</button>
        <button type="button" className="secondary" disabled={save.isPending} onClick={() => { setEditing(null); }}>Cancel</button>
      </div>
      <ErrorMessage error={save.error} />
    </div>
  );
}
