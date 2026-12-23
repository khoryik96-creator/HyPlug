// A job's description on Job details (and the job's ads): the latest uploaded
// job description file, shown as it looks, like a CV (a PDF or picture as it
// is; a Word, RTF or ODT file as its PDF copy; a picture browsers cannot draw,
// HEIC or TIFF, as its text), else the description pasted in.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { jobJdFilesKey } from "../api/keys";
import { ErrorMessage } from "./ErrorMessage";
import { useFileUrl } from "./FileViewer";
import { PdfFrame } from "./PdfFrame";
import { browserShows, notShown } from "../fileShown";

type JdFile = Schemas["JdFile"];
const inline = (f: JdFile) => browserShows(f.contentType);

/** The job's job description files, newest first (refreshed while one is read or its PDF made). */
export function useJdFiles(jobId: string) {
  return useQuery({
    queryKey: jobJdFilesKey(jobId),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/jd-files", { params: { path: { jobId } } })).items,
    // Every 2 s while a file is read or its PDF made, for up to 3 minutes (a worker that is down does not poll forever).
    refetchInterval: (q) => (q.state.dataUpdateCount < 90 && q.state.data?.some((f) => f.status === "reading" || f.pdfStatus === "queued") ? 2000 : false),
  });
}

export function JobDescriptionView({ jobId, pasted }: { jobId: string; pasted: string | null }) {
  const files = useJdFiles(jobId);
  const latest = files.data?.[0];
  if (!files.data && !files.error) return <p className="muted">Loading…</p>;
  if (!latest) return <p className="pre job-description">{pasted ?? <span className="muted">No description yet.</span>}</p>;
  return <JdFilePreview jobId={jobId} file={latest} />;
}

/** One uploaded job description as it looks. choose: shown in place of its name, to pick another. readable: a picture
 * at its full width, to scroll in, as a CV's is (beside a call, 1.255.0); else the whole of it at once. */
export function JdFilePreview({ jobId, file, choose, readable = false }: { jobId: string; file: JdFile; choose?: ReactNode; readable?: boolean }) {
  const queryClient = useQueryClient();
  // A Word file uploaded before previews began: its PDF copy is made once, on first view.
  const make = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/jd-files/{jdFileId}/pdf", { params: { path: { jdFileId: file.id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobJdFilesKey(jobId) }),
  });
  const picture = file.contentType.startsWith("image/"); // one browsers draw is inline; HEIC or TIFF: its text, said why
  const office = !inline(file) && !picture && file.contentType !== "text/plain";
  const needsCopy = office && file.pdfStatus === null;
  const { mutate, isIdle } = make;
  useEffect(() => { if (needsCopy && isIdle) mutate(); }, [needsCopy, isIdle, mutate]);
  return (
    <div className="jd-preview">
      <p className="muted small">From the uploaded file {choose || <strong>{file.fileName}</strong>}</p>
      {inline(file)
        ? <InlineFile path={`/v1/jd-files/${file.id}/file`} type={file.contentType} title={file.fileName} readable={readable} />
        : file.pdfStatus === "ready"
          ? <InlineFile path={`/v1/jd-files/${file.id}/pdf`} type="application/pdf" title={file.fileName} />
          : <>
            {/* Its text meanwhile: a preview being made (or one that never comes) does not hide it. */}
            {office && (file.pdfStatus === "queued" || (needsCopy && !make.isError)) && <p className="muted small" role="status">Making a preview of the Word file… its text meanwhile:</p>}
            {picture && <p className="muted small">{notShown(file.contentType)}</p>}
            <ErrorMessage error={make.error} />
            {file.details?.description
              ? <p className="pre job-description cv-like">{file.details.description}</p>
              : <p className="muted">{file.status === "reading" ? "Reading the file…" : "The file's text could not be shown: download it from the job's Job details to see it."}</p>}
          </>}
    </div>
  );
}

/** A PDF or picture inside the page, as the CV preview shows one. */
function InlineFile({ path, type, title, readable = false }: { path: string; type: string; title: string; readable?: boolean }) {
  const { url, blob, error } = useFileUrl(path, type);
  if (error) return <ErrorMessage error={error} />;
  if (!url || !blob) return <p className="muted">Making the preview…</p>;
  if (readable && type.startsWith("image/")) return <div className="cv-picture"><img src={url} alt={title} /></div>;
  return type.startsWith("image/")
    ? <img className="jd-preview-body" src={url} alt={title} />
    : <PdfFrame className="jd-preview-body" title={title} url={url} file={blob} />;
}
