// The files kept with a contact, a job or a placement (1.301.0): what was
// added here and what the JobAdder import brought (its type and date there
// kept). View, download, drop more in, and delete them for those given
// attachments:delete (Settings › Roles). A placement's show pay, so only
// those who see its salary and fee get them (seesFilesOf).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { addRecordFile, downloadFrom } from "../api/files";
import { placementFileCountsKey, recordFilesKey } from "../api/keys";
import { formatWhen } from "../labels";
import { DownloadIcon, IconButton, PaperclipIcon, TrashIcon, ViewIcon } from "./ActionIcons";
import { addEach } from "./addEach";
import { CV_TYPES, DropZone } from "./DropZone";
import { ErrorMessage } from "./ErrorMessage";
import { FileViewer } from "./FileViewer";
import { fileBadge, fileSize } from "./fileKind";
import { QuickAddDialog } from "./QuickAddDialog";
import { type RecordKind, seesFilesOf, useRecordFiles } from "./recordFilesRead";
import { browserShows } from "../fileShown";
import "./filesOfRecord.css";

type RecordFile = Schemas["Attachment"];

const CHANGES: Record<RecordKind, Permission> = { contact: "contacts:update", job: "jobs:update", placement: "placements:manage" };
const fileUrl = (f: RecordFile) => `/v1/attachments/${f.id}/file`;

export function RecordFiles({ of, id, permissions, title }: {
  of: RecordKind; id: string; permissions: Permission[];
  /** Said above the list, with how many there are; none where the place says it already (a tab, a dialog). */
  title?: string;
}) {
  const queryClient = useQueryClient();
  const sees = seesFilesOf(of, permissions);
  const files = useRecordFiles(of, id, sees);
  const again = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: recordFilesKey(of, id) }),
    ...(of === "placement" ? [queryClient.invalidateQueries({ queryKey: placementFileCountsKey })] : []),
  ]);
  const upload = useMutation({
    mutationFn: (list: File[]) => addEach(list, (f) => addRecordFile(of, id, f)),
    onSettled: again,
  });
  const remove = useMutation({
    mutationFn: async (f: RecordFile) => { unwrap(await api.DELETE("/v1/attachments/{attachmentId}", { params: { path: { attachmentId: f.id } } })); },
    onSettled: again,
  });
  const download = useMutation({ mutationFn: (f: RecordFile) => downloadFrom(fileUrl(f), f.fileName, f.contentType) });
  const [viewing, setViewing] = useState<RecordFile | null>(null);
  if (!sees) return null;
  const canAdd = permissions.includes("attachments:create") && permissions.includes(CHANGES[of]);
  const canDelete = permissions.includes("attachments:delete");
  const list = files.data ?? [];
  const viewable = (f: RecordFile) => browserShows(f.contentType);

  return (
    <div className="record-files" role="group" aria-label={title ?? "Files"}>
      {title && <h4>{title} {list.length > 0 && <span className="muted">({String(list.length)})</span>}</h4>}
      <ErrorMessage error={files.error ?? upload.error ?? remove.error ?? download.error} />
      {files.isPending && <p className="muted small">Loading…</p>}
      {list.length > 0 && (
        <ul className="company-doc-list">
          {list.map((f) => (
            <li key={f.id} className="doc-line">
              <span className={`doc-icon ${fileBadge(f).toLowerCase()}`} aria-hidden="true">{fileBadge(f)}</span>
              <div className="doc-main">
                <button type="button" className="doc-name" title={viewable(f) ? `View ${f.fileName}` : `Download ${f.fileName}`}
                  onClick={() => { if (viewable(f)) setViewing(f); else download.mutate(f); }}>{f.fileName}</button>
                <div className="doc-meta">
                  {f.sourceType && <span className="pill one-line">{f.sourceType}</span>}
                  {f.importedFrom && <span className="pill one-line" title="Brought over by the JobAdder import; the date is JobAdder’s">From JobAdder</span>}
                  <span>{fileSize(f.sizeBytes)} · added {formatWhen(f.createdAt)}{f.createdByName ? ` by ${f.createdByName}` : ""}</span>
                </div>
              </div>
              <div className="doc-buttons">
                {viewable(f) && <IconButton label={`View ${f.fileName}`} tip="View file" icon={<ViewIcon />} className="icon-outline"
                  onClick={() => { setViewing(f); }} />}
                <IconButton label={`Download ${f.fileName}`} tip="Download file" icon={<DownloadIcon />} className="icon-outline"
                  onClick={() => { download.mutate(f); }} />
                {/* Always there; only those given attachments:delete (admins, to start with) may use it. */}
                <IconButton label={`Delete ${f.fileName}`} tip={canDelete ? "Delete file" : "Only admins delete files: ask one, or for the “Delete files” permission"}
                  icon={<TrashIcon />} className="icon-outline" danger disabled={!canDelete || remove.isPending}
                  onClick={() => { if (window.confirm(`Delete ${f.fileName}? This cannot be undone.`)) remove.mutate(f); }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length === 0 && !canAdd && files.isSuccess && <p className="muted small">No files.</p>}
      {viewing && (
        <FileViewer title={viewing.fileName} path={fileUrl(viewing)} type={viewing.contentType} onClose={() => { setViewing(null); }}
          actions={<button type="button" onClick={() => { download.mutate(viewing); }}>Download</button>} />
      )}
      {canAdd && (
        <DropZone compact accept={CV_TYPES} multiple disabled={upload.isPending} label={upload.isPending ? "Uploading…" : "Drop a file here"}
          hint="PDF, Word, text or a picture" onFiles={(f) => { upload.mutate(f); }} />
      )}
    </div>
  );
}

/** A placement's files behind a paperclip with how many: opened over the Placements list. */
export function PlacementFiles({ p, files, permissions }: { p: Schemas["Placement"]; files: number; permissions: Permission[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={files > 0 ? "placement-files" : "placement-files none"} title="Files kept with this placement"
        aria-label={files > 0 ? `${String(files)} ${files === 1 ? "file" : "files"} of ${p.candidateName}’s placement` : `Add a file to ${p.candidateName}’s placement`}
        onClick={() => { setOpen(true); }}><PaperclipIcon />{files > 0 && <span aria-hidden="true">{files}</span>}</button>
      {open && (
        <QuickAddDialog title={`Files: ${p.candidateName} · ${p.jobTitle}`} onClose={() => { setOpen(false); }}>
          <RecordFiles of="placement" id={p.id} permissions={permissions} />
          <div className="row record-files-foot"><button type="button" onClick={() => { setOpen(false); }}>Close</button></div>
        </QuickAddDialog>
      )}
    </>
  );
}
