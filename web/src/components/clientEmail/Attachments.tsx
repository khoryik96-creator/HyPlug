// What goes with the email: the candidate's CVs from the ATS (a formatted CV
// as PDF too, once made), a job's original JD (an ad goes as its careers-page link in the message), and files from the
// computer. Attach files and Attach JD sit in the message's toolbar, left of
// Insert field (1.111.1); the list of what is attached stays under it.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { api, type Schemas, throwFor, unwrap } from "../../api/client";
import { getToken } from "../../auth";
import { FileIcon, PaperclipIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { adLinkHtml, jobFile, JobFilePicker } from "../JobFilePicker";
import { type AttachedProfile, AttachedProfiles } from "./AttachedProfiles";

export type CvChoice = Schemas["EmailCvAttachment"];
type Upload = Schemas["EmailAttachment"];

const SOURCE: Record<string, string> = { original: "Original", jobstreet: "JobStreet", linkedin: "LinkedIn", formatted: "Formatted", other: "Other" };
const mb = (bytes: number) => bytes < 1048576 ? `${String(Math.max(1, Math.round(bytes / 1024)))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

/** Attach files and Attach JD (in the message's toolbar, left of Insert field), and what they open: the JD
 * picker, and an upload that failed. */
export function useEmailAttach({ uploads, onUploads, onBusy, jobId, onInsert }: {
  uploads: Upload[];
  onUploads: (v: Upload[]) => void;
  onBusy?: (busy: boolean) => void;
  /** The job the email is about, offered first for its JD. */
  jobId?: string;
  /** Puts something in the message where the cursor was (an ad's link on the careers page). */
  onInsert?: (html: string) => void;
}) {
  const upload = useMutation({
    onMutate:()=>{onBusy?.(true);},
    onSettled:()=>{onBusy?.(false);},
    mutationFn: async (files: File[]) => {
      const out: Upload[] = [];
      for (const f of files) {
        const body = new FormData();
        body.append("file", f);
        const res = await fetch("/v1/email-attachments", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
        if (!res.ok) await throwFor(res);
        out.push((await res.json()) as Upload);
      }
      return out;
    },
    onSuccess: (added) => { onUploads([...uploads, ...added]); },
  });
  const [picking, setPicking] = useState(false);
  const attachJd = useMutation({
    mutationFn: jobFile,
    onSuccess: (file) => { setPicking(false); upload.mutate([file]); },
  });
  const input = useRef<HTMLInputElement>(null);
  const tools = <>
    <button type="button" className="secondary small email-attach" disabled={upload.isPending} onClick={() => { input.current?.click(); }}>
      <PaperclipIcon /> {upload.isPending ? "Uploading…" : "Attach files"}
    </button>
    <button type="button" className="secondary small email-attach" aria-expanded={picking} disabled={upload.isPending} onClick={() => { setPicking(!picking); }}>
      <FileIcon /> Attach JD
    </button>
    <input ref={input} type="file" multiple hidden aria-label="Attach files" onChange={(e) => {
      const files = [...(e.target.files ?? [])];
      if (files.length > 0) upload.mutate(files);
      e.target.value = "";
    }} />
  </>;
  const panel = <>
    {picking && <JobFilePicker jobId={jobId} action="Attach" busy={attachJd.isPending} error={attachJd.error}
      onPick={(choice) => {
        if (choice.kind === "original") { attachJd.mutate(choice); return; }
        onInsert?.(adLinkHtml(choice)); // the ad on the careers page: a link in the message, not a file
        setPicking(false);
      }} onClose={() => { setPicking(false); }} />}
    <ErrorMessage error={upload.error} />
  </>;
  return { tools, panel };
}

/** The files going with the email (added with useEmailAttach's buttons): the candidate's CVs to tick, and those uploaded. */
export function Attachments({ candidateId, canSeeCvs, cvs, onCvs, uploads, onUploads, others = [] }: {
  candidateId: string;
  /** Files chosen elsewhere (each candidate's profile, on an email about several), listed here too (1.142.0). */
  others?: AttachedProfile[];
  canSeeCvs: boolean;
  cvs: CvChoice[];
  onCvs: (v: CvChoice[]) => void;
  uploads: Upload[];
  onUploads: (v: Upload[]) => void;
}) {
  const docs = useQuery({
    queryKey: ["documents", candidateId],
    enabled: canSeeCvs,
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId } } })).items,
  });
  const has = (id: string, asPdf: boolean) => cvs.some((c) => c.documentId === id && Boolean(c.asPdf) === asPdf);
  const toggle = (id: string, asPdf: boolean) => {
    onCvs(has(id, asPdf) ? cvs.filter((c) => !(c.documentId === id && Boolean(c.asPdf) === asPdf)) : [...cvs, { documentId: id, asPdf }]);
  };
  const count = cvs.length + uploads.length;
  const ats = canSeeCvs ? docs.data ?? [] : [];

  return (
    <section className="email-attachments" aria-label="Attachments">
      <div className="email-attachments-head">
        <span className="email-attachments-title">Attachments</span>
        <span className="muted small">{count + others.length} of 10 · 20 MB in all</span>
      </div>
      {canSeeCvs && (
        <div className="email-attachments-cvs">
          <span className="muted small">From the ATS</span>
          {docs.data?.length === 0 && <span className="muted small">This candidate has no CV yet.</span>}
          {ats.map((d) => (
            <span key={d.id} className="file-chip-group">
              <label className={`file-chip choice${has(d.id, false) ? " on" : ""}`}>
                <input type="checkbox" checked={has(d.id, false)} onChange={() => { toggle(d.id, false); }} />
                {SOURCE[d.source] ?? d.source}: {d.fileName} <span className="muted">({mb(d.sizeBytes)})</span>
              </label>
              {d.source === "formatted" && d.pdfStatus === "ready" && (
                <label className={`file-chip choice${has(d.id, true) ? " on" : ""}`}>
                  <input type="checkbox" checked={has(d.id, true)} onChange={() => { toggle(d.id, true); }} /> as PDF
                </label>
              )}
            </span>
          ))}
        </div>
      )}
      <AttachedProfiles profiles={others} />
      {uploads.length > 0 && (
        <ul className="file-chips" aria-label="Files attached">
          {uploads.map((u) => (
            <li key={u.id} className="file-chip">
              <PaperclipIcon /> {u.fileName} <span className="muted">({mb(u.sizeBytes)})</span>
              <button type="button" className="file-chip-remove" aria-label={`Remove ${u.fileName}`}
                onClick={() => { onUploads(uploads.filter((x) => x.id !== u.id)); }}>×</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The most files, and bytes, one email takes (the server checks too). */
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

/** Too many files, or too large: what to say (null when within the limits). */
export function attachmentProblem(uploads: Upload[], others = 0): string | null {
  const count = uploads.length + others;
  const bytes = uploads.reduce((sum, u) => sum + u.sizeBytes, 0);
  if (count > MAX_ATTACHMENTS) return `${String(count)} files attached: an email takes at most ${String(MAX_ATTACHMENTS)}. Take some out.`;
  if (bytes > MAX_ATTACHMENT_BYTES) return `The files come to ${mb(bytes)}: an email takes at most 20 MB in all. Take some out.`;
  return null;
}

/**
 * The files uploaded for an email, as chips to take out, under the message (no bar: 1.133.0); a red
 * warning only past 10 files or 20 MB.
 */
export function AttachedFiles({ uploads, onUploads, others = 0 }: { uploads: Upload[]; onUploads: (v: Upload[]) => void; others?: number }) {
  const problem = attachmentProblem(uploads, others);
  if (uploads.length === 0 && !problem) return null;
  return (
    <div className="email-attached">
      {uploads.length > 0 && (
        <ul className="file-chips" aria-label="Files attached">
          {uploads.map((u) => (
            <li key={u.id} className="file-chip">
              <PaperclipIcon /> {u.fileName} <span className="muted">({mb(u.sizeBytes)})</span>
              <button type="button" className="file-chip-remove" aria-label={`Remove ${u.fileName}`}
                onClick={() => { onUploads(uploads.filter((x) => x.id !== u.id)); }}>×</button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="error small" role="alert">{problem}</p>}
    </div>
  );
}
