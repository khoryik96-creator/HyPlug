// The job's JD for a candidate (1.103.0): choose a job, then its original JD
// (the file as uploaded, which may name the client) or one of its ads' blind
// JD as a PDF. Email windows attach the file; WhatsApp, which carries no
// files, puts in a private link to it, open for 14 days.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { fetchFile } from "../api/files";
import { CloseIcon, FileIcon, IconButton, PdfDownloadIcon, WordDownloadIcon } from "./ActionIcons";
import { exportName } from "./AdVersions";
import { ErrorMessage } from "./ErrorMessage";

export type JobFileChoice =
  | { kind: "original"; jobId: string; jdFileId: string; fileName: string; contentType: string }
  | { kind: "blind"; jobId: string; adId: string; fileName: string };

/** The chosen file, fetched to attach to an email. */
export async function jobFile(choice: JobFileChoice): Promise<File> {
  const [path, type] = choice.kind === "original"
    ? [`/v1/jd-files/${choice.jdFileId}/file`, choice.contentType]
    : [`/v1/job-ads/${choice.adId}/export?version=blind&format=pdf`, "application/pdf"];
  return new File([await fetchFile(path, type)], choice.fileName, { type });
}

/** A private link to the chosen file, open for 14 days (WhatsApp). */
export async function jobFileLink(choice: JobFileChoice): Promise<Schemas["SharedJobFile"]> {
  return unwrap(await api.POST("/v1/jobs/{jobId}/shared-files", {
    params: { path: { jobId: choice.jobId } },
    body: choice.kind === "original" ? { jdFileId: choice.jdFileId } : { adId: choice.adId },
  }));
}

const isWord = (name: string) => /\.docx?$/i.test(name);

/** Pick a job (the one given first), then its original JD or an ad's blind JD. */
export function JobFilePicker({ jobId, action, busy = false, error, onPick, onClose }: {
  jobId?: string; action: string; busy?: boolean; error?: unknown;
  onPick: (choice: JobFileChoice) => void; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(jobId ?? "");
  const found = useQuery({
    queryKey: ["jobs", "pick", search],
    queryFn: async () => unwrap(await api.GET("/v1/jobs", { params: { query: { q: search || undefined, status: "open", limit: 8 } } })).items,
  });
  const given = useQuery({
    queryKey: ["job", jobId],
    enabled: Boolean(jobId),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}", { params: { path: { jobId: jobId ?? "" } } })),
  });
  const jds = useQuery({
    queryKey: ["jd-files", chosen],
    enabled: Boolean(chosen),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/jd-files", { params: { path: { jobId: chosen } } })).items,
  });
  const ads = useQuery({
    queryKey: ["job-ads", chosen],
    enabled: Boolean(chosen),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/ads", { params: { path: { jobId: chosen } } })).items,
  });
  const jobs = [...(given.data ? [given.data] : []), ...(found.data ?? []).filter((j) => j.id !== jobId)];
  const originals = (jds.data ?? []).filter((f) => f.status !== "failed");
  return (
    <section className="job-file-picker" aria-label="The job's JD">
      <div className="row spread">
        <strong>{action} the job&rsquo;s JD</strong>
        <IconButton label="Close" icon={<CloseIcon />} onClick={onClose} />
      </div>
      <label className="field">Job
        <input type="search" value={search} placeholder="Search open jobs" onChange={(e) => { setSearch(e.target.value); }} />
      </label>
      <div className="job-file-jobs" role="radiogroup" aria-label="Jobs">
        {jobs.map((j) => (
          <label key={j.id} className={`file-chip choice${chosen === j.id ? " on" : ""}`}>
            <input type="radio" name="job-file-job" checked={chosen === j.id} onChange={() => { setChosen(j.id); }} />
            {j.title}{j.companyName ? ` · ${j.companyName}` : ""}
          </label>
        ))}
        {found.data?.length === 0 && !given.data && <span className="muted small">No open job matches.</span>}
      </div>
      {chosen && jds.data && ads.data && (
        <div className="job-file-files">
          <span className="muted small">Original JD, as uploaded (it may name the client)</span>
          {originals.map((f) => (
            <button key={f.id} type="button" className="file-chip" disabled={busy}
              onClick={() => { onPick({ kind: "original", jobId: chosen, jdFileId: f.id, fileName: f.fileName, contentType: f.contentType }); }}>
              {isWord(f.fileName) ? <WordDownloadIcon /> : <FileIcon />} {f.fileName}
            </button>
          ))}
          {originals.length === 0 && <span className="muted small">None kept with this job.</span>}
          <span className="muted small">Blind JD, as a PDF (the client not named)</span>
          {ads.data.map((ad) => (
            <button key={ad.id} type="button" className="file-chip" disabled={busy}
              onClick={() => { onPick({ kind: "blind", jobId: chosen, adId: ad.id, fileName: exportName(ad.blindTitle, "blind", "pdf") }); }}>
              <PdfDownloadIcon /> {exportName(ad.blindTitle, "blind", "pdf")}
            </button>
          ))}
          {ads.data.length === 0 && <span className="muted small">No ad yet: write one on the job&rsquo;s Job ads tab.</span>}
        </div>
      )}
      <ErrorMessage error={error ?? found.error ?? jds.error ?? ads.error} />
    </section>
  );
}
