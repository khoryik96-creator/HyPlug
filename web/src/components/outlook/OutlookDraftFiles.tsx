import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";

import type { Schemas } from "../../api/client";
import { FileIcon, PaperclipIcon } from "../ActionIcons";
import { copyText } from "../CopyButton";
import { adLinkHtml, jobFile, JobFilePicker } from "../JobFilePicker";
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


/** Attach file and Attach JD (in the message's toolbar, left of Insert field), and the JD picker they open.
 * onInsert puts an ad's link in the message; without it (a message edited only in Outlook) the link is copied. */
export function useDraftAttach({ disabled, onAdd, onInsert }: { disabled: boolean; onAdd: (file: File) => void; onInsert?: (html: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  // The job's original JD, attached as a file of the draft; an ad, as its link on the careers page in the message.
  const attachJd = useMutation({ mutationFn: jobFile, onSuccess: (file) => { setPicking(false); onAdd(file); } });
  const tools = <>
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
  const [copied, setCopied] = useState("");
  const panel = <>
    {picking && <JobFilePicker action="Attach" busy={attachJd.isPending} error={attachJd.error}
      onPick={(choice) => {
        if (choice.kind === "original") { attachJd.mutate(choice); return; }
        setPicking(false);
        if (onInsert) { onInsert(adLinkHtml(choice)); return; }
        // A message edited only in Outlook (too long here): the link to paste there (shown, where it could not be copied).
        void copyText(choice.url).then((done) => {
          setCopied(done ? "Link to the ad copied: paste it in the message in Outlook." : `Paste this link to the ad in the message in Outlook: ${choice.url}`);
        });
      }} onClose={() => { setPicking(false); }} />}
    {copied && <p className="muted small" role="status">{copied}</p>}
  </>;
  return { tools, panel };
}

/** The draft's files. tools and panel: Attach file and Attach JD shown here, where the message has no toolbar (a long one, edited in Outlook). */
export function OutlookDraftFiles({ draft, disabled, onRemove, views, tools, panel }: {
  draft?: Schemas["OutlookDraft"]; disabled: boolean; views?: Record<string, string>;
  onRemove: (attachment: Schemas["OutlookAttachment"]) => void; tools?: ReactNode; panel?: ReactNode;
}) {
  // Listed whenever the draft exists: Outlook can say a forward has no attachments
  // while it is still copying them, so the flag alone would hide them.
  return <section className="full outlook-draft-files" aria-label="Draft attachments">
    {draft ? <OutlookAttachments messageId={draft.messageId} tools={tools} quietWhenEmpty views={views} remove={{
      disabled, onPick: (file) => { if (window.confirm(`Remove ${file.fileName} from this Outlook draft?`)) onRemove(file); },
    }} /> : tools && <div className="row outlook-draft-file-head">{tools}</div>}
    {panel}
  </section>;
}
