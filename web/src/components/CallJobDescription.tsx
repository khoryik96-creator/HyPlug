// The Job description tab beside a call (1.255.0): what the client asks for,
// to read from while talking. The jobs the candidate is on are offered first
// (the latest open one is chosen by itself), any other is a search away. The
// description is the one the job's own page shows; never its budget or fees.
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { loadApplications } from "../api/applications";
import { api, type Permission, unwrap } from "../api/client";
import { candidateApplicationsKey, jobAdsKey, jobKey } from "../api/keys";
import { AdText } from "./AdText";
import { type CallJob, callJobs, jobName, keepCallJob, readCallJob, searchEveryJob } from "./callJobs";
import { ErrorMessage } from "./ErrorMessage";
import { JdFilePreview, useJdFiles } from "./JobDescriptionView";
import { SearchPicker } from "./SearchPicker";

const useJob = (id: string) => useQuery({
  queryKey: jobKey(id),
  queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}", { params: { path: { jobId: id } } })),
});

export function CallJobDescription({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const searchId = useId();
  const seesJobs = permissions.includes("pipeline:read"); // which jobs a candidate is on
  const apps = useQuery({
    queryKey: candidateApplicationsKey(candidateId),
    queryFn: ({ signal }) => loadApplications("candidate", candidateId, signal),
    enabled: seesJobs,
  });
  const [chosen, setChosen] = useState(() => readCallJob(candidateId));
  const theirs = callJobs(apps.data?.items ?? []);
  // Chosen by itself once: a job they are added to during the call does not take the place of the one being read.
  const first = theirs.find((j) => j.now)?.id;
  if (!chosen.jobId && first) setChosen({ ...chosen, jobId: first });
  const { jobId } = chosen;
  const choose = (id: string) => {
    const next = { jobId: id, foundId: theirs.some((j) => j.id === id) ? chosen.foundId : id };
    setChosen(next);
    keepCallJob(candidateId, next);
  };
  if (apps.isLoading) return <p className="panel muted">Loading…</p>;

  const now = theirs.filter((j) => j.now);
  const earlier = theirs.filter((j) => !j.now);
  const found = [...new Set([chosen.foundId, jobId])].filter((id): id is string => id !== null && !theirs.some((j) => j.id === id));
  return (
    <section className="panel" aria-label="Job description">
      <ErrorMessage error={apps.error} />
      {!jobId && !apps.error && (
        <p className="muted">
          {theirs.length > 0 ? "Not on an open job now. Choose an earlier one, or search for any job, to read its description here."
            : `${seesJobs ? "Not on a job yet. " : ""}Search for any job to read its description here.`}
        </p>
      )}
      <div className="row call-job-row">
        {theirs.length + found.length > 0 && (
          <select aria-label="Job" value={jobId ?? ""} onChange={(e) => { choose(e.target.value); }}>
            {!jobId && <option value="" disabled>Choose a job</option>}
            <Group label="Jobs they are on" jobs={now} />
            <Group label="Earlier jobs" jobs={earlier} />
            {found.length > 0 && <optgroup label="Found by search">{found.map((id) => <FoundJob key={id} id={id} />)}</optgroup>}
          </select>
        )}
        {/* A tab of its own: the call is never left. */}
        {jobId && <a className="doc-btn" href={`#/jobs/${jobId}`} target="_blank" rel="noreferrer">Open job ↗</a>}
        <div className="call-job-search">
          <label className="visually-hidden" htmlFor={searchId}>Search any job</label>
          <SearchPicker id={searchId} value={null} onChange={(j) => { if (j) choose(j.id); }} search={searchEveryJob} queryKey={["jobs", "every"]}
            placeholder={jobId ? "Search another job: title or company" : "Search by title or company"} noMatch="No job matches." />
        </div>
      </div>
      {jobId && <JobText key={jobId} jobId={jobId} />}
    </section>
  );
}

function Group({ label, jobs }: { label: string; jobs: CallJob[] }) {
  return jobs.length > 0 && <optgroup label={label}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</optgroup>;
}

function FoundJob({ id }: { id: string }) {
  const job = useJob(id);
  return <option value={id}>{job.data ? jobName(job.data.title, job.data.companyName, job.data.status) : job.error ? "A job that could not be opened" : "Loading…"}</option>;
}

/** The job's description file as its page shows it (the newest, or another picked), else the text pasted on the job, else its ad's. */
function JobText({ jobId }: { jobId: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const job = useJob(jobId);
  const files = useJdFiles(jobId);
  const pasted = job.data?.description?.trim();
  const ads = useQuery({
    queryKey: jobAdsKey(jobId),
    enabled: files.data?.length === 0 && job.isSuccess && !pasted,
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/ads", { params: { path: { jobId } } })).items,
  });
  const list = files.data ?? [];
  const file = list.find((f) => f.id === picked) ?? list[0];
  if (file) {
    return <JdFilePreview key={file.id} jobId={jobId} file={file} choose={list.length > 1 && (
      <select aria-label="Job description file" value={file.id} onChange={(e) => { setPicked(e.target.value); }}>
        {list.map((f) => <option key={f.id} value={f.id}>{f.fileName}</option>)}
      </select>
    )} />;
  }
  const error = job.error ?? files.error ?? ads.error;
  if (error) return <ErrorMessage error={error} />;
  if (!files.data || !job.data) return <p className="muted">Loading…</p>;
  if (pasted) return <p className="pre job-description cv-like">{pasted}</p>;
  if (!ads.data) return <p className="muted">Loading…</p>;
  // The ad candidates read now, else the newest one written.
  const written = ads.data.filter((a) => a.description?.trim());
  const ad = written.find((a) => a.status === "published") ?? written[0];
  if (!ad?.description) return <p className="muted">This job has no description yet.</p>;
  return (
    <div className="jd-preview">
      <p className="muted small">From the job&rsquo;s ad <strong>{ad.title}</strong></p>
      <div className="job-description cv-like"><AdText text={ad.description} /></div>
    </div>
  );
}
