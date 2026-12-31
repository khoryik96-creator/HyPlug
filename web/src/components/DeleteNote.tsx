// Deleting a note (1.127.0): your own with Delete notes (notes:delete), and
// anyone's with Delete anyone's notes too (notes.any:delete; owners and admins
// by default), a call's notes too (a call's whole recording is its own,
// sensitive note, deleted on its own). Asked first: it cannot be undone. The
// record's Activity says it was deleted (never what it said). The call no
// longer counts on the dashboard and in reports (a screening or update call's
// own record goes with its note).
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { activityKey, lastContactsKey, notesKey, screeningCallsKey } from "../api/keys";
import { NOTE_KIND } from "../labels";
import { IconButton, TrashIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { refreshBriefs } from "./jobbrief/briefsRead";
import { notificationsKey } from "./Notifications";

/** The kind of note, as the question says it ("this update call note"). */
const what = (n: Schemas["Note"]) => `this ${NOTE_KIND[n.kind].toLowerCase()}${/note$/i.test(NOTE_KIND[n.kind]) ? "" : " note"}`;

/** A reference check from a file: its file goes too, from CV and files or the Bin (1.158.0). */
const withFile = ({ file }: Schemas["Note"]) => {
  if (!file) return "";
  return file.available ? ` Its file, ${file.fileName}, is deleted from CV and files too.` : ` Its file, ${file.fileName}, is deleted from the Bin too if it is there.`;
};

/** A call tagged Job brief: the jobs that use it do without it. */
const withBrief = ({ jobBrief }: Schemas["Note"]) => (jobBrief ? " It is tagged Job brief: the jobs that use it as their brief stop using it." : "");

/** The replies under it go with it. */
const withReplies = ({ replies = [] }: Schemas["Note"]) => {
  if (replies.length === 0) return "";
  return replies.length === 1 ? " The reply under it goes too." : ` The ${String(replies.length)} replies under it go too.`;
};

export function DeleteNote({ note, onDeleted, label = "Delete note", tip = "Delete this note" }: { note: Schemas["Note"]; onDeleted: () => void;
  /** Its name and tip where another note's Delete is beside it (a call's full call, under the call's own). */
  label?: string; tip?: string }) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => { unwrap(await api.DELETE("/v1/notes/{noteId}", { params: { path: { noteId: note.id } } })); },
    onSuccess: async () => {
      onDeleted();
      await Promise.all([
        client.invalidateQueries({ queryKey: notesKey(note.subjectType, note.subjectId) }),
        client.invalidateQueries({ queryKey: activityKey(note.subjectType, note.subjectId) }),
        client.invalidateQueries({ queryKey: lastContactsKey() }), // it may have been the last contact a list shows
        ...(note.subjectType === "candidate" ? [client.invalidateQueries({ queryKey: screeningCallsKey(note.subjectId) })] : []),
        ...(note.jobBrief ? [refreshBriefs(client)] : []),
        client.invalidateQueries({ queryKey: ["reports"] }), // the dashboard's and reports' call counts
        // Its /date reminders go with it: out of your tasks, and today's out of the bell.
        client.invalidateQueries({ queryKey: ["tasks"] }),
        client.invalidateQueries({ queryKey: notificationsKey }),
        client.invalidateQueries({ queryKey: ["calendar"] }), // and one Bola set, off your calendar (1.253.13)
        // A reference check from a file takes its file off CV and files (1.158.0).
        ...(note.file ? [client.invalidateQueries({ queryKey: ["documents", note.subjectId] }), client.invalidateQueries({ queryKey: ["bin"] })] : []),
      ]);
    },
  });
  return (
    <>
      <IconButton label={label} tip={tip} icon={<TrashIcon />} danger disabled={remove.isPending}
        onClick={() => { if (window.confirm(`Delete ${what(note)} by ${note.authorName}?${withFile(note)}${withBrief(note)}${withReplies(note)} It cannot be undone.`)) remove.mutate(); }} />
      <ErrorMessage error={remove.error} />
    </>
  );
}
