import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { downloadFrom, outlookAttachmentFilePath, outlookAttachmentPdfPath, outlookAttachmentsZipPath } from "../../api/files";
import { DownloadIcon, IconButton, TrashIcon } from "../ActionIcons";
import { isCvFileName } from "../DropZone";
import { ErrorMessage } from "../ErrorMessage";
import { FileViewer } from "../FileViewer";
import { useCan } from "../useCan";
import { usePreviewBeside } from "./AttachmentPreview";
import { localMail } from "./localMail";
import { CreateJobButton, isJdFileName } from "./CreateJobButton";
import { ImportCvButton } from "./ImportCvButton";
import type { Sender } from "./outlookCvImports";

type Attachment = Schemas["OutlookAttachment"];

/** How many files show before "Show all" (as Outlook folds a long list). */
export const FIRST_FILES = 4;

/** A Word file (or RTF, OpenDocument text), previewed as the PDF the server makes of it. */
export function isWordFileName(fileName: string): boolean {
  return /\.(docx?|rtf|odt)$/i.test(fileName);
}

/** What the viewer can show in the app (as Outlook previews them): a PDF or a picture; null for anything else. */
export function viewableType(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") return "application/pdf";
  const pictures: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
  return pictures[ext] ?? null;
}

function attachmentSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 ** 2) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function OutlookAttachments({ messageId, canImportCv = false, userId, sender, remove, tools, quietWhenEmpty = false, views }: {
  messageId: string;
  /** Who sent the email: Import CV sends it along (1.192.0). */
  sender?: Sender;
  /** A draft: no "No files attached." line (nor heading) when it has none. */
  quietWhenEmpty?: boolean;
  canImportCv?: boolean;
  /** Who imports a CV (Import CV shows only with one). */
  userId?: string;
  remove?: { disabled: boolean; onPick: (file: Attachment) => void };
  tools?: ReactNode;
  /** CVs attached from HyPlug, by name: where their PDF is seen (a Word CV too). */
  views?: Record<string, string>;
}) {
  const canCreateJob = useCan("jobs:create");
  const attachments = useQuery({
    queryKey: ["outlook", "attachments", messageId],
    // A received email's files, from this browser's copy when it has one (a draft's change as it is written).
    queryFn: async ({ signal }) => {
      const kept = remove ? null : await localMail.read("files", messageId);
      if (kept && "files" in kept) return kept.files;
      const files = unwrap(await api.GET("/v1/outlook/messages/{messageId}/attachments", { params: { path: { messageId } }, signal }));
      if (!remove) void localMail.keep("files", messageId, { files });
      return files;
    },
    gcTime: 0,
    retry: false,
  });
  const download = useMutation({
    mutationFn: (file: Attachment) => downloadFrom(
      outlookAttachmentFilePath(messageId, file.id),
      file.fileName,
      "application/octet-stream",
    ),
  });
  // As in Outlook: with two files or more, all of them at once in a .zip (not in a draft being written).
  const all = useMutation({
    mutationFn: () => downloadFrom(outlookAttachmentsZipPath(messageId), "Attachments.zip", "application/zip"),
  });
  const [viewing, setViewing] = useState<Attachment | null>(null);
  // What a file opens in the viewer: HyPlug's copy of a CV attached from it, the attachment itself (a PDF, a
  // picture), or the PDF the server makes of a Word file.
  const viewOf = (file: Attachment): { path: string; type: string; made?: boolean } | null => {
    const own = views?.[file.fileName];
    if (own) return { path: own, type: "application/pdf" };
    if (!file.downloadable) return null;
    const type = viewableType(file.fileName);
    if (type) return { path: outlookAttachmentFilePath(messageId, file.id), type };
    // A Word file the AI worker takes (savable: within a candidate's upload limit).
    return file.savable && isWordFileName(file.fileName) ? { path: outlookAttachmentPdfPath(messageId, file.id), type: "application/pdf", made: true } : null;
  };
  const view = viewing && viewOf(viewing);
  // Beside the message where there is room (as Outlook shows it), else in the viewer over the page.
  const beside = usePreviewBeside();
  const open = (file: Attachment) => {
    const seen = viewOf(file);
    if (beside && seen) beside({ title: file.fileName, ...seen, download: () => { download.mutate(file); } });
    else setViewing(file);
  };
  const [showAll, setShowAll] = useState(false);
  const files = attachments.data?.items ?? [];
  const shown = showAll ? files : files.slice(0, FIRST_FILES);
  const several = !remove && (attachments.data?.items.filter((f) => f.downloadable).length ?? 0) > 1;
  const downloadAll = several && <button type="button" className="secondary small" disabled={all.isPending}
    onClick={() => { all.mutate(); }}><DownloadIcon /> {all.isPending ? "Downloading…" : "Download all"}</button>;
  return <section className="outlook-attachments" aria-label="Attachments">
    {tools ? <div className="row outlook-draft-file-head">{tools}</div>
      : !(quietWhenEmpty && files.length === 0) && <div className="row outlook-draft-file-head"><h4>Attachments</h4>{downloadAll}</div>}
    <ErrorMessage error={all.error} />
    {attachments.isPending && <p className="muted" role="status">Loading attachments…</p>}
    <ErrorMessage error={attachments.error}>
      <button type="button" onClick={() => { void attachments.refetch(); }} disabled={attachments.isFetching}>Try again</button>
    </ErrorMessage>
    <ErrorMessage error={download.error} />
    {!quietWhenEmpty && attachments.data?.items.length === 0 && !attachments.data.more && <p className="muted">No files attached.</p>}
    {shown.length > 0 && <ul>
      {shown.map((file) => <li key={file.id}>
        <span>{viewOf(file)
          ? <button type="button" className="link outlook-attachment-open" title="Open to view" onClick={() => { open(file); }}><strong>{file.fileName}</strong></button>
          : <strong>{file.fileName}</strong>} <small className="muted">{attachmentSize(file.sizeBytes)}</small></span>
        <div className="row outlook-attachment-buttons">
          {file.downloadable ? <>
            <IconButton label={`Download ${file.fileName}`} tip={download.isPending && download.variables.id === file.id ? "Downloading…" : "Download"}
              icon={<DownloadIcon />} disabled={download.isPending} onClick={() => { download.mutate(file); }} />
            {canImportCv && userId && file.savable && isCvFileName(file.fileName) && <ImportCvButton userId={userId} messageId={messageId} file={file} sender={sender} />}
            {!remove && canCreateJob && isJdFileName(file.fileName) && <CreateJobButton messageId={messageId} file={file} />}
          </> : <small className="muted">Available in Outlook</small>}
          {remove && <IconButton label={`Remove ${file.fileName}`} tip="Remove attachment" icon={<TrashIcon />} danger
            disabled={remove.disabled} onClick={() => { remove.onPick(file); }} />}
        </div>
      </li>)}
    </ul>}
    {files.length > FIRST_FILES && (
      <button type="button" className="link outlook-attachments-more" aria-expanded={showAll} onClick={() => { setShowAll(!showAll); }}>
        {showAll ? "Show fewer" : `Show all ${String(files.length)} attachments`}
      </button>
    )}
    {attachments.data?.more && <p className="muted">Open in Outlook to see the remaining attachments.</p>}
    {viewing && view && <FileViewer title={viewing.fileName} path={view.path}
      type={view.type} made={view.made} onClose={() => { setViewing(null); }}
      actions={<button type="button" disabled={download.isPending} onClick={() => { download.mutate(viewing); }}><DownloadIcon /> Download</button>} />}
  </section>;
}
