// The tag Job brief (1.308.0) on a call with a client's contact: on it the client said what a job asks for. Put on while the
// call is written up, or later on the kept one; the client's jobs can use the call from then on (their Job brief tab).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { activityKey, notesKey } from "../../api/keys";
import { BriefcaseIcon, CheckIcon, PlusIcon } from "../ActionIcons";
import { myUserId } from "../AttendeePicker";
import { ErrorMessage } from "../ErrorMessage";
import { lacks } from "../noteEditing";
import { mayBeBrief, refreshBriefs } from "./briefsRead";
import "./job-brief.css";

type Note = Schemas["Note"];

/** The tag as said: in a list, to whoever may not change it, and on what is made with a job's brief. */
export function BriefTag({ on = false, title }: { on?: boolean | undefined; title?: string }) {
  return on ? <span className="brief-tag" title={title}><BriefcaseIcon />Job brief</span> : null;
}

/** The tag as a button, pressed while the call has it. */
export function BriefToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="brief-toggle" aria-pressed={on} onClick={() => { onChange(!on); }}
      title={on ? "Tagged: the client's jobs can use this call as their brief" : "Tag it, so that the client's jobs can use this call as their brief"}>
      {on ? <CheckIcon /> : <PlusIcon />}Job brief
    </button>
  );
}

const TAKE_OFF = "Take the tag Job brief off this call? The jobs that use it as their brief stop using it.";

/**
 * The tag on a kept call, beside its kind: put on and taken off by whoever may edit the call, only said to the others.
 * While the call's words are being changed (`still`) it is only said too: one change at a time.
 */
export function NoteBrief({ note, permissions, still }: { note: Note; permissions: readonly Permission[]; still: boolean }) {
  const client = useQueryClient();
  const [me] = useState(myUserId);
  const save = useMutation({
    mutationFn: async (jobBrief: boolean) => {
      unwrap(await api.PATCH("/v1/notes/{noteId}", { params: { path: { noteId: note.id } }, body: { version: note.version, jobBrief } }));
    },
    // Refused as changed by someone meanwhile, the call is read again too: pressed once more, it is saved.
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: notesKey(note.subjectType, note.subjectId) }),
      client.invalidateQueries({ queryKey: activityKey(note.subjectType, note.subjectId) }),
      refreshBriefs(client),
    ]),
  });
  if (!mayBeBrief(note.subjectType, note.kind)) return null;
  if (still || lacks("edit", note, me, permissions) !== null) return <BriefTag on={note.jobBrief} />;
  const change = (on: boolean) => {
    if (save.isPending || (!on && !window.confirm(TAKE_OFF))) return;
    save.mutate(on);
  };
  return <>
    <BriefToggle on={save.isPending ? save.variables : note.jobBrief === true} onChange={change} />
    {save.error && <div className="brief-problem"><ErrorMessage error={save.error} /></div>}
  </>;
}
