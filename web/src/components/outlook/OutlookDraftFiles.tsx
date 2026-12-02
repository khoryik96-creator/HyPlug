import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";

import type { Schemas } from "../../api/client";
import { FileIcon, PaperclipIcon } from "../ActionIcons";
import { jobFile, JobFilePicker } from "../JobFilePicker";
import { OutlookAttachments } from "./OutlookAttachments";

export const maxDraftFileSize = 10 << 20;

/** The CVs attached to a draft from HyPlug, by name, where their PDF is seen;
 * and setting one once its file is attached (with no path: a file of that name
 * attached another way, or removed, so none is shown for it). */
export function useCvViews(): [Record<string, string>, (name: string, path?: string) => void] {
  const [views, setViews] = useState<Record<string, string>>({});
  return [views, (name, path) => {
    setViews((was) => {
      const next = { ...was };
      if (path) next[name] = path;
      else delete next[name]; // eslint-disable-line @typescript-eslint/no-dynamic-delete -- a name chosen at run time
      return next;
    });
  }];
}


export function OutlookDraftFiles({ draft, disabled, onAdd, onRemove, views }: {
  draft?: Schemas["OutlookDraft"]; disabled: boolean; views?: Record<string, string>;
  onAdd: (file: File) => void; onRemove: (attachment: Schemas["OutlookAttachment"]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  // The job's original JD or blind JD, attached as a file of the draft.
  const attachJd = useMutation({ mutationFn: jobFile, onSuccess: (file) => { setPicking(false); onAdd(file); } });
  const picker = <>
    <button type="button" className="secondary small outlook-attach" disabled={disabled} onClick={() => { input.current?.click(); }}>
      <PaperclipIcon /> Attach file
    </button>
    <input ref={input} type="file" hidden aria-label="Attachment file" disabled={disabled} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onAdd(file);
    }} />
    <button type="button" className="secondary small outlook-attach" aria-expanded={picking} disabled={disabled} onClick={() => { setPicking(!picking); }}>
      <FileIcon /> Attach JD
    </button>
  </>;
  const jd = picking && <JobFilePicker action="Attach" busy={attachJd.isPending} error={attachJd.error}
    onPick={(choice) => { attachJd.mutate(choice); }} onClose={() => { setPicking(false); }} />;
  // Listed whenever the draft exists: Outlook can say a forward has no attachments
  // while it is still copying them, so the flag alone would hide them.
  return <section className="full outlook-draft-files" aria-label="Draft attachments">
    {draft ? <OutlookAttachments messageId={draft.messageId} tools={picker} quietWhenEmpty views={views} remove={{
      disabled, onPick: (file) => { if (window.confirm(`Remove ${file.fileName} from this Outlook draft?`)) onRemove(file); },
    }} /> : <div className="row outlook-draft-file-head">{picker}</div>}
    {jd}
  </section>;
}
