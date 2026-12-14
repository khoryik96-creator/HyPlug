// "Where they are now" (1.186.0): a thin line under a candidate's name with the
// jobs they are on now (job · client, stage, days in it, the next interview)
// and the last contact with them. Each part reads only what the viewer's
// role may read already, with the same reads (and cache) as the tabs below.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Candidate, type Permission, unwrap } from "../api/client";
import { loadApplications } from "../api/applications";
import { applicationInterviewsKey, candidateApplicationsKey, candidateEmailsKey, notesKey } from "../api/keys";
import { timeAgo } from "../labels";
import { CalendarIcon } from "./ActionIcons";
import { daysInStage, timeInStage, waitTone, when } from "./ApplicationCard";
import { useStageCategories } from "./stages/categories";
import { stageLabel, useColumnsOfJobs } from "./stages/columns";
import { justQueued, lastContact, liveApplications, nextInterview, SHOWN_JOBS } from "./whereNowRules";

const QUEUED_LOOK_AGAIN = 3000; // ms

export function WhereNow({ candidate: c, permissions, onMore, now: given }: {
  candidate: Candidate; permissions: Permission[];
  /** "+N more": the Jobs tab, with every job. */
  onMore: () => void;
  /** The time to count days from (tests); else when the page opened. */
  now?: number;
}) {
  const [opened] = useState(() => Date.now());
  const now = given ?? opened;
  const canPipeline = permissions.includes("pipeline:read");
  const apps = useQuery({
    queryKey: candidateApplicationsKey(c.id),
    queryFn: ({ signal }) => loadApplications("candidate", c.id, signal),
    enabled: canPipeline,
  });
  const cats = useStageCategories(canPipeline).data?.items;
  const live = canPipeline ? liveApplications(apps.data?.items ?? []) : [];
  const shown = live.slice(0, SHOWN_JOBS);
  const columnsOf = useColumnsOfJobs(shown, canPipeline); // each job's own stage names (its template's)
  const interviews = useQueries({
    queries: shown.map((a) => ({
      queryKey: applicationInterviewsKey(a.id),
      queryFn: async () => unwrap(await api.GET("/v1/applications/{applicationId}/interviews", { params: { path: { applicationId: a.id } } })).items,
      enabled: permissions.includes("interviews:read"),
    })),
  });
  const notes = useQuery({
    queryKey: notesKey("candidate", c.id),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType: "candidate", subjectId: c.id } } })),
    enabled: permissions.includes("notes:read"),
  });
  // Only how each email got on (no subject or message, not counted as shown a salary): who it went to, when, by whom.
  // One just written is on its way (sent in the background): looked at again until it is sent. Not for one
  // queued for later (an interview reminder): that would ask every few seconds for days.
  const emails = useQuery({
    queryKey: [...candidateEmailsKey(c.id), "contact"],
    queryFn: async () => unwrap(await api.GET("/v1/emails", { params: { query: { candidateId: c.id, statusOnly: true } } })).items,
    enabled: permissions.includes("emails:read"),
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (justQueued(q.state.data, Date.now()) ? QUEUED_LOOK_AGAIN : false),
  });
  const contact = lastContact(notes.data?.items, emails.data, [c.email, c.altEmail]);
  if (shown.length === 0 && !contact) return null;

  return (
    <div className="banner-now">
      {shown.length > 0 && (
        <ul className="now-jobs" aria-label="Jobs they are on now">
          {shown.map((a, i) => {
            const at = nextInterview(interviews[i]?.data, now);
            return (
              <li key={a.id}>
                <a className="now-chip" href={`#/jobs/${a.jobId}`} title="Open the job's pipeline">
                  <span className="now-job"><strong>{a.jobTitle}</strong> · {a.companyName}</span>
                  <span className="now-stage">{stageLabel(a, columnsOf(a.jobId), cats)}</span>
                  <span className={`now-days${waitTone(a, daysInStage(a, now))}`}>{timeInStage(a, now)}</span>
                  {at && <span className="now-when"><CalendarIcon /><span className="visually-hidden">Interview </span>{when.format(new Date(at))}</span>}
                </a>
              </li>
            );
          })}
          {live.length > shown.length && (
            <li><button type="button" className="link now-more" onClick={onMore}>+{live.length - shown.length} more</button></li>
          )}
        </ul>
      )}
      {contact && <p className="now-contact">Last contact: {contact.kind} {timeAgo(contact.at, now)}{contact.by && `, by ${contact.by}`}</p>}
    </div>
  );
}
