// The job's JD for a candidate (1.103.0): choose a job, then its original JD
// (the file as uploaded, which may name the client) or one of its published
// ads, as a link to it on the company's careers page (1.115.0; the candidate
// reads it there, blind if it was published blind, and can apply from it). Email windows attach
// the original JD, and put the ad's link in the message; WhatsApp, which
// carries no files, puts in a private link to the original (open for at least
// 90 days) or the ad's link.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { careersUrl } from "../careersRoute";
import { fetchFile } from "../api/files";
import { CloseIcon, FileIcon, IconButton, LinkIcon, WordDownloadIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";

export type JobFileChoice =
  | { kind: "original"; jobId: string; jdFileId: string; fileName: string; contentType: string }
  | { kind: "ad"; jobId: string; adId: string; title: string; url: string };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The ad's link for a message: its title, linked to the ad on the careers page. */
export const adLinkHtml = (choice: { title: string; url: string }) => `<a href="${escape(choice.url)}">${escape(choice.title)}</a>`;

/** The original JD, fetched to attach to an email. */
export async function jobFile(choice: Extract<JobFileChoice, { kind: "original" }>): Promise<File> {
  return new File([await fetchFile(`/v1/jd-files/${choice.jdFileId}/file`, choice.contentType)], choice.fileName, { type: choice.contentType });
}

/** A private link to the original JD, open for 90 days after it was last used (WhatsApp). */
export async function jobFileLink(choice: Extract<JobFileChoice, { kind: "original" }>): Promise<Schemas["SharedJobFile"]> {
  return unwrap(await api.POST("/v1/jobs/{jobId}/shared-files", { params: { path: { jobId: choice.jobId } }, body: { jdFileId: choice.jdFileId } }));
}

/** Today in the browser, as YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("en-CA");
/** Whether the careers page shows the ad: published, and not past its closing date (a dead link otherwise). */
export const onCareersPage = (ad: Schemas["JobAd"]) => ad.status === "published" && (!ad.closesOn || ad.closesOn >= today());

/** The ad's title as the careers page shows it: the blind one when it is published blind. */
const shownTitle = (ad: Schemas["JobAd"]) => (ad.publishBlind && ad.blindTitle) || ad.title;

const isWord = (name: string) => /\.docx?$/i.test(name);

/** Pick a job (the one given first), then its original JD or an ad's blind JD. blind: only what does not name the client. */
export function JobFilePicker({ jobId, action, blind = false, busy = false, error, onPick, onClose }: {
  jobId?: string; action: string; blind?: boolean; busy?: boolean; error?: unknown;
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
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const slug = me.data?.tenant.careersSlug;
  const jobs = [...(given.data ? [given.data] : []), ...(found.data ?? []).filter((j) => j.id !== jobId)];
  const published = (ads.data ?? []).filter((ad) => onCareersPage(ad) && (!blind || ad.publishBlind));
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
      {chosen && jds.data && ads.data && slug && (
        <div className="job-file-files">
          {!blind && <>
            <span className="muted small">Original JD, as uploaded (it may name the client)</span>
            {originals.map((f) => (
              <button key={f.id} type="button" className="file-chip" disabled={busy}
                onClick={() => { onPick({ kind: "original", jobId: chosen, jdFileId: f.id, fileName: f.fileName, contentType: f.contentType }); }}>
                {isWord(f.fileName) ? <WordDownloadIcon /> : <FileIcon />} {f.fileName}
              </button>
            ))}
            {originals.length === 0 && <span className="muted small">None kept with this job.</span>}
          </>}
          <span className="muted small">The {blind && "blind "}ad on your careers page, as a link (they can read it and apply there)</span>
          {published.map((ad) => (
            <button key={ad.id} type="button" className="file-chip" disabled={busy}
              onClick={() => { onPick({ kind: "ad", jobId: chosen, adId: ad.id, title: shownTitle(ad), url: careersUrl(window.location.origin, slug, ad.id) }); }}>
              <LinkIcon /> {shownTitle(ad)}{ad.publishBlind ? " (blind)" : ""}
            </button>
          ))}
          {published.length === 0 && (
            <span className="muted small">{ads.data.length === 0 ? "No ad yet: write one on the job’s Job ads tab."
              : blind ? "No blind ad on the careers page now: publish one blind on the job’s Job ads tab."
                : "No ad on the careers page now: publish one (or move its closing date) on the job’s Job ads tab."}</span>
          )}
        </div>
      )}
      <ErrorMessage error={error ?? found.error ?? jds.error ?? ads.error ?? me.error} />
    </section>
  );
}
