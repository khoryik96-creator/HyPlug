// "Add 3 to a job ▾" for the chosen candidates (1.188.0): pick an open job
// (the newest show; type to find another) and they go on its pipeline at its
// first stage. Those already on it are skipped, and the bar says so.
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { jobsKey } from "../api/keys";
import { type AddedToJob, addedText, searchOpenJobs, useAddManyToJob } from "./addToJob";
import { ErrorMessage } from "./ErrorMessage";
import type { Picked } from "./SearchPicker";
import "./add-to-job.css";

/** The open jobs to choose from, with a box to find one: choosing one calls onPick. */
export function JobMenu({ label, onPick, onClose }: { label: string; onPick: (job: Picked) => void; onClose: () => void }) {
  const [find, setFind] = useState("");
  const typed = find.trim();
  const jobs = useQuery({ queryKey: [...jobsKey, "open-menu", typed], queryFn: () => searchOpenJobs(typed) });
  return (
    <div className="job-menu" role="group" aria-label={label} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } }}>
      <input aria-label="Find an open job" placeholder="Find an open job" autoFocus value={find} onChange={(e) => { setFind(e.target.value); }} />
      <ul>
        {jobs.data?.map((j) => (
          <li key={j.id}>
            <button type="button" onClick={() => { onPick({ id: j.id, name: j.name }); }}>
              <span className="job-menu-title">{j.name}</span>{j.detail && <small> · {j.detail}</small>}
            </button>
          </li>
        ))}
        {jobs.data?.length === 0 && <li className="muted small">{typed ? "No open job matches." : "No open jobs."}</li>}
      </ul>
      <ErrorMessage error={jobs.error} />
    </div>
  );
}

/** Closes when a click lands outside `box`, while `open`. */
export function useClickAway(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", away);
    return () => { document.removeEventListener("mousedown", away); };
  }, [open, close]);
  return box;
}

export function AddManyToJob({ ids, look }: { ids: string[];
  /** The button's own look and words, where the bar has its own (beside a CV). */
  look?: { className: string; label: ReactNode };
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<{ job: Picked; result: AddedToJob } | null>(null);
  const close = useCallback(() => { setOpen(false); }, []);
  const box = useClickAway(open, close);
  const add = useAddManyToJob();
  const pick = (job: Picked) => {
    setOpen(false);
    setDone(null);
    add.mutate({ jobId: job.id, candidateIds: ids }, { onSuccess: (result) => { setDone({ job, result }); } });
  };
  return (
    <div className="add-to-job" ref={box}>
      <button type="button" className={look?.className} aria-expanded={open} aria-haspopup="true" disabled={add.isPending} onClick={() => { setOpen(!open); add.reset(); }}>
        {look?.label ?? (add.isPending ? "Adding…" : `Add ${String(ids.length)} to a job ▾`)}
      </button>
      {open && <JobMenu label="Open jobs to add them to" onPick={pick} onClose={close} />}
      {done && (
        <span className="add-to-job-done" role="status">
          {addedText(done.result)} · <a href={`#/jobs/${done.job.id}`}>{done.job.name}</a>
        </span>
      )}
      <ErrorMessage error={add.error} />
    </div>
  );
}
