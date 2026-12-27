// The jobs open at a company, beside a list: each with how far it is, and a
// press away.
import type { Permission, Schemas } from "../../../api/client";
import { ErrorMessage } from "../../ErrorMessage";
import { useJobProgress } from "../../JobProgressTable";
import { useOpenJobsOf } from "../../ofCompany";
import { Chevron } from "./Chevron";

/** How many are shown; the rest are on the company's page. */
const SHOWN = 6;
/** How far this many are is asked for at once (the API takes no more). */
const ASKED = 100;

const STEPS: [keyof Schemas["StageCounts"], (n: string) => string][] = [
  ["applied", (n) => `${n} applied`], ["screening", (n) => `${n} in screening`], ["submitted", (n) => `${n} submitted`],
  ["interview", (n) => `${n} at interview`], ["offer", (n) => `${n} with an offer`], ["placed", (n) => `${n} placed`],
];

/** How far a job is: "3 in screening, 1 at interview". */
const stagesSaid = (p: Schemas["JobProgress"]) => STEPS.filter(([s]) => p.stageCounts[s] > 0).map(([s, say]) => say(String(p.stageCounts[s]))).join(", ") || "Nobody on it yet";

/** How many are still in process on a job. */
const inProcess = (p: Schemas["JobProgress"]) => STEPS.reduce((n, [s]) => (s === "placed" ? n : n + p.stageCounts[s]), 0);

/** A company's open jobs, and what is known of each: nothing is asked for that they may not see. */
export function useOpenJobs(companyId: string, permissions: readonly Permission[]) {
  const { data: jobs, error } = useOpenJobsOf(companyId, permissions.includes("jobs:read"));
  const progress = useJobProgress(permissions.includes("pipeline:read") ? jobs?.slice(0, ASKED).map((j) => j.id) ?? [] : []).data;
  return {
    jobs, progress, error,
    /** On all of them together; undefined while it is not known. */
    inProcess: jobs && progress && jobs.length <= ASKED ? jobs.reduce((n, j) => { const p = progress.get(j.id); return p ? n + inProcess(p) : n; }, 0) : undefined,
  };
}

export function OpenJobs({ title, companyId, permissions, none }: {
  title: string; companyId: string; permissions: readonly Permission[];
  /** Said when there is none. */
  none: string;
}) {
  const { jobs, progress, error } = useOpenJobs(companyId, permissions);
  if (!permissions.includes("jobs:read")) return null;
  return (
    <section>
      <h4>{title}</h4>
      <ErrorMessage error={error} />
      {!jobs && !error && <p className="cvs-more">Loading…</p>}
      {jobs?.length === 0 && <p className="cvs-more">{none}</p>}
      {jobs?.slice(0, SHOWN).map((j) => {
        const p = progress?.get(j.id);
        return (
          <a key={j.id} className="cvs-open-job" href={`#/jobs/${j.id}`} title="Open the job's pipeline">
            <span><strong>{j.title}</strong><small>{[j.status === "on_hold" ? "On hold" : "", p ? stagesSaid(p) : j.location].filter(Boolean).join(" · ")}</small></span><Chevron />
          </a>
        );
      })}
      {jobs && jobs.length > SHOWN && <a className="small" href={`#/companies/${companyId}?tab=jobs`}>All {jobs.length} open jobs</a>}
    </section>
  );
}
