// AI candidate search from a job (1.188.0): "Use a job" fills the search from
// an open job's description (no pasting its JD again), and each result's Add
// puts that person on the job the search was started from, or asks which job
// when there is none (an earlier search, or one started without a job).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { api, unwrap } from "../../api/client";
import { applicationsKey, jobsKey } from "../../api/keys";
import { JobMenu, useClickAway } from "../AddManyToJob";
import { addOneToJob, searchOpenJobs } from "../addToJob";
import { ErrorMessage } from "../ErrorMessage";
import { type Picked, SearchPicker } from "../SearchPicker";
import "../add-to-job.css";

/** The job's title and description, as the search's job description. */
export function jobAsJd(title: string, description: string | null | undefined): string {
  return [title, description?.trim()].filter(Boolean).join("\n\n");
}

/** "Use a job": choosing an open job fills the search from its description. */
export function UseAJob({ job, onJob }: { job: Picked | null; onJob: (job: Picked | null, jd?: string) => void }) {
  const read = useMutation({
    mutationFn: async (picked: Picked) => unwrap(await api.GET("/v1/jobs/{jobId}", { params: { path: { jobId: picked.id } } })),
    onSuccess: (j, picked) => { onJob(picked, jobAsJd(j.title, j.description)); },
  });
  return (
    <div className="power-search-field">
      <span className="power-search-label">Use a job <span className="muted small">its description fills the search, and Add puts those found on it</span></span>
      <SearchPicker value={job} queryKey={jobsKey} placeholder="Type an open job's title" noMatch="No open job matches." search={searchOpenJobs}
        onChange={(p) => { read.reset(); if (p) read.mutate(p); else onJob(null); }} />
      {read.isPending && <span className="muted small" role="status">Reading the job…</span>}
      {read.data && !read.data.description?.trim() && <span className="muted small" role="status">This job has no description yet: paste the JD, or give the job one.</span>}
      <ErrorMessage error={read.error} />
    </div>
  );
}

/** Add on a result: puts the person on the job the search was started from, or asks which job when there is none. */
export function AddResult({ candidateId, name, job }: { candidateId: string; name: string; job: Picked | null }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const close = useCallback(() => { setAsking(false); }, []);
  const box = useClickAway(asking, close);
  const add = useMutation({
    mutationFn: (to: Picked) => addOneToJob(to.id, candidateId),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: applicationsKey }); },
  });
  const done = add.data !== undefined ? add.variables : undefined;
  const addTo = (to: Picked) => { setAsking(false); add.mutate(to); };
  // Added to one job: another job used since can be added to as well.
  const offer = !done || (job !== null && job.id !== done.id);
  return (
    <div className="fit-add add-to-job" ref={box}>
      {done && <span className="small" role="status">{add.data ? "Added to" : "Already on"} <a href={`#/jobs/${done.id}`}>{done.name}</a></span>}
      {!offer ? null : job ? (
        <button type="button" className="small-button" disabled={add.isPending} aria-label={`Add ${name} to ${job.name}`} onClick={() => { addTo(job); }}>
          {add.isPending ? "Adding…" : "Add"}
        </button>
      ) : (
        <button type="button" className="small-button" disabled={add.isPending} aria-expanded={asking} aria-haspopup="true"
          aria-label={`Add ${name} to a job`} onClick={() => { setAsking(!asking); }}>
          {add.isPending ? "Adding…" : "Add ▾"}
        </button>
      )}
      {asking && <JobMenu label={`Which job to add ${name} to`} onPick={addTo} onClose={close} />}
      <ErrorMessage error={add.error} />
    </div>
  );
}
