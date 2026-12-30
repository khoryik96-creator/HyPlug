import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { Application, Permission } from "../api/client";
import { loadApplications } from "../api/applications";
import { candidateApplicationsKey, jobsKey } from "../api/keys";
import { IconButton, PlusIcon } from "./ActionIcons";
import { CandidateJobCard } from "./CandidateJobCard";
import { useStageCategories } from "./stages/categories";
import { stageLabel, useColumnsOfJobs } from "./stages/columns";
import { ClientEmail } from "./clientEmail/ClientEmail";
import { ErrorMessage } from "./ErrorMessage";
import { searchOpenJobs, useAddToJob } from "./addToJob";
import { type Picked, SearchPicker } from "./SearchPicker";
import { useInterviewDates } from "./InterviewDatePrompt";
import { needsDetails, StagePrompt } from "./StagePrompt";
import { type MoveRequest, useMoveApplication } from "./useMoveApplication";
import { WhatsAppDialog } from "./WhatsApp";

/** The jobs a candidate is on, with their stage; add them to another job. */
export function CandidateApplications({ candidateId, candidateName, hasNumber, canUpdate, permissions }: {
  candidateId: string; candidateName?: string; hasNumber?: boolean; canUpdate: boolean; permissions: Permission[];
}) {
  const list = useQuery({
    queryKey: candidateApplicationsKey(candidateId),
    queryFn: ({ signal }) => loadApplications("candidate", candidateId, signal),
  });
  const cats = useStageCategories().data?.items;
  // Each job's own stages (its template's), as its board has them: the badge and "Move to…" follow them.
  const columnsOf = useColumnsOfJobs(list.data?.items);
  const move = useMoveApplication();
  // Offer and Placed ask for the offer or the placement report first.
  const [asking, setAsking] = useState<MoveRequest | null>(null);
  // Moved to an interview stage: when is the interview? (optional, 1.147.0)
  const dates = useInterviewDates(permissions, undefined, (id) => {
    if (!list.data) return undefined;
    const a = list.data.items.find((x) => x.id === id);
    return a?.stage === "interview" ? stageLabel(a, columnsOf(a.jobId), cats) : null; // moved on, or off this candidate
  });
  const requestMove = (m: MoveRequest) => {
    if (needsDetails(m, permissions)) setAsking(m);
    else dates.after(move.mutateAsync(m), m);
  };
  const [job, setJob] = useState<Picked | null>(null);
  const [emailing, setEmailing] = useState<string | null>(null); // the application the client email is about
  const [reaching, setReaching] = useState<Application | null>(null); // the job they are written to about on WhatsApp
  const add = useAddToJob(candidateId, () => { setJob(null); });

  return (
    <section className="panel" aria-label="Jobs">
      <h3>Jobs</h3>
      <ErrorMessage error={list.error ?? move.error} />
      {list.data && list.data.items.length === 0 && <p className="muted">Not on any job yet.</p>}
      <ul className="app-cards">
        {list.data?.items.map((a) => { const columns = columnsOf(a.jobId); return (
          <CandidateJobCard key={a.id} app={a} columns={columns} cats={cats} candidateName={candidateName} hasNumber={hasNumber} canUpdate={canUpdate} permissions={permissions}
            moving={move.isPending} onMove={requestMove} onEmail={() => { setEmailing(a.id); }} onWhatsApp={() => { setReaching(a); }}>
            {asking?.app.id === a.id && (asking.stage === "offer" || asking.stage === "placed") && (
              <StagePrompt app={a} stage={asking.stage} step={asking.step} here={stageLabel(a, columns, cats)} permissions={permissions} onMove={(m) => { dates.after(move.mutateAsync(m), m); }} onClose={() => { setAsking(null); }} />
            )}
            {dates.current === a.id && dates.prompt}
          </CandidateJobCard>
        ); })}
      </ul>
      {emailing && (
        <ClientEmail key={emailing} candidateId={candidateId} applicationId={emailing} permissions={permissions} onClose={() => { setEmailing(null); }} />
      )}
      {reaching && (
        <WhatsAppDialog subject={{ kind: "candidate", id: candidateId, name: reaching.candidateName }} applicationId={reaching.id} reachOut onClose={() => { setReaching(null); }} />
      )}
      {canUpdate && (
        <div className="row">
          <SearchPicker
            value={job}
            onChange={(p) => { setJob(p); add.reset(); }}
            queryKey={jobsKey}
            placeholder="Add to a job"
            noMatch="No open job matches."
            search={searchOpenJobs}
          />
          {job && <IconButton label="Add to job" icon={<PlusIcon />} disabled={add.isPending} onClick={() => { add.mutate(job.id); }} />}
          <ErrorMessage error={add.error} />
        </div>
      )}
    </section>
  );
}
