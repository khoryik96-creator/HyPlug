// The Jobs tab beside a CV: every job they are on now with the client, their
// stage, how long they are in it and the next interview; then the jobs that
// are over.
import { useQueries } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { applicationInterviewsKey } from "../../api/keys";
import { CalendarIcon } from "../../components/ActionIcons";
import { daysInStage, timeInStage, waitTone, when } from "../../components/ApplicationCard";
import { ErrorMessage } from "../../components/ErrorMessage";
import { type Column, stageLabel, useColumnsOfJobs } from "../../components/stages/columns";
import { nextInterview } from "../../components/whereNowRules";
import { CLOSE_REASON, STAGE } from "../../labels";
import { useTheirJobs } from "./theirs";

type Application = Schemas["Application"];
const STEPS: Schemas["Stage"][] = ["applied", "screening", "submitted", "interview", "offer"];

export function SideJobs({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const [now] = useState(() => Date.now());
  const { live, over, ready, error, cats } = useTheirJobs(candidateId, permissions);
  const columnsOf = useColumnsOfJobs(live); // each job's own stage names (its template's)
  const interviews = useQueries({
    queries: live.map((a) => ({
      queryKey: applicationInterviewsKey(a.id),
      queryFn: async () => unwrap(await api.GET("/v1/applications/{applicationId}/interviews", { params: { path: { applicationId: a.id } } })).items,
      enabled: permissions.includes("interviews:read"),
    })),
  });
  return (
    <>
      <ErrorMessage error={error} />
      {live.length === 0 && !error && <p className="cvs-more">{ready ? "On no job now." : "Loading…"}</p>}
      {live.map((a, i) => <JobCard key={a.id} app={a} columns={columnsOf(a.jobId)} cats={cats} now={now} interview={nextInterview(interviews[i]?.data, now)} />)}
      {over.length > 0 && (
        <section>
          <h4>Earlier</h4>
          <ul className="cvs-over">
            {over.map((a) => <li key={a.id}><a href={`#/jobs/${a.jobId}`}>{a.jobTitle}</a><span className="cvs-more">{a.companyName}</span><span className="cvs-more">{ended(a)}, {day(a.stageChangedAt)}</span></li>)}
          </ul>
        </section>
      )}
      <a className="small" href={`#/candidates/${candidateId}?tab=jobs`}>Move them on, on their profile</a>
    </>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Why a job is over for them: how it ended for them, or for the job itself. */
function ended(a: Application): string {
  if (!STEPS.includes(a.stage)) return a.stage === "rejected" && a.reason ? `${STAGE[a.stage]} (${CLOSE_REASON[a.reason].toLowerCase()})` : STAGE[a.stage];
  return a.jobStatus === "filled" ? "Job filled" : "Job closed";
}

/** A job they are on: the job, its client and their stage, with five bars for how far that is; the rest where there is room for it. */
export function JobCard({ app: a, columns, cats, now, interview }: {
  app: Application; columns: Column[] | undefined; cats: Parameters<typeof stageLabel>[2];
  /** The time to count days from: with it, how long they are in the stage. */
  now?: number; interview?: string | null;
}) {
  const done = STEPS.indexOf(a.stage);
  return (
    <a className="cvs-job-card" href={`#/jobs/${a.jobId}`} title="Open the job's pipeline">
      <strong>{a.jobTitle}</strong>
      <span className="cvs-job-at"><span>{a.companyName}</span><b>{stageLabel(a, columns, cats)}</b></span>
      <span className="cvs-steps" aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={i <= done ? "on" : undefined} />)}</span>
      {now !== undefined && <span className="cvs-job-more"><span className={`cvs-wait${waitTone(a, daysInStage(a, now))}`}>In this stage {since(a, now)}</span>
        {interview && <span><CalendarIcon /><span className="visually-hidden">Interview </span>{when.format(new Date(interview))}</span>}</span>}
    </a>
  );
}

const since = (a: Application, now: number) => { const t = timeInStage(a, now); return t === "today" ? "since today" : `for ${t}`; };
