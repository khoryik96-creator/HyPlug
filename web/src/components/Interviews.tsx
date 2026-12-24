import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { downloadFrom } from "../api/files";
import { applicationInterviewsKey, interviewsKey } from "../api/keys";
import { INTERVIEW_MODE, INTERVIEW_STATUS, RECOMMENDATION, formatWhen } from "../labels";
import { CalendarIcon, CalendarPlusIcon, CheckIcon, CloseIcon, EditIcon, IconActions, IconButton, IconSeparator, MailIcon, NotForThisIcon } from "./ActionIcons";
import { EmailComposer } from "./EmailComposer";
import { ErrorMessage } from "./ErrorMessage";
import { InterviewForm } from "./InterviewForm";
import { InterviewInvitation } from "./InterviewInvitation";
import { IconPlace, InPlace, Opened, type Place } from "./Place";
import { ServiceMark } from "./calendar/Composer";
import { joinOf, SHORT_LABEL, TEAMS_LOCATION } from "./calendar/meeting";

type Interview = Schemas["Interview"];

/** An application's interviews, with scheduling for those who may. buttonAt: the card's place for Schedule interview. */
export function ApplicationInterviews({ applicationId, candidateId, candidateName, closed, permissions, buttonAt }: { applicationId: string; candidateId?: string; candidateName?: string; closed: boolean; permissions: Permission[]; buttonAt?: Place }) {
  const [scheduling, setScheduling] = useState(false);
  const list = useQuery({
    queryKey: applicationInterviewsKey(applicationId),
    queryFn: async () => unwrap(await api.GET("/v1/applications/{applicationId}/interviews", { params: { path: { applicationId } } })).items,
  });
  const canSchedule = permissions.includes("interviews:schedule");
  return (
    <>
      {canSchedule && !closed && (
        <InPlace at={buttonAt}>
          {scheduling ? <IconPlace /> : <IconButton label="Schedule interview" icon={<CalendarPlusIcon />} onClick={() => { setScheduling(true); }} />}
        </InPlace>
      )}
      {(list.error || scheduling || (list.data?.length ?? 0) > 0) && (
        <div className="interviews">
          <ErrorMessage error={list.error} />
          {list.data?.map((iv) => <InterviewItem key={iv.id} interview={iv} permissions={permissions} />)}
          {scheduling && (
            <Opened><InterviewForm applicationId={applicationId} candidateId={candidateId} candidateName={candidateName} permissions={permissions} onDone={() => { setScheduling(false); }} /></Opened>
          )}
        </div>
      )}
    </>
  );
}

/** One interview: when, how, who, its feedback, and what the user may do with it. */
export function InterviewItem({ interview: iv, permissions, showCandidate = false }: { interview: Interview; permissions: Permission[]; showCandidate?: boolean }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [beside, setBeside] = useState<HTMLElement | null>(null); // after its text: the invitation's and the feedback's buttons
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: interviewsKey });
    await queryClient.invalidateQueries({ queryKey: applicationInterviewsKey(iv.applicationId) });
  };
  const setStatus = useMutation({
    mutationFn: async (status: Interview["status"]) =>
      unwrap(await api.PATCH("/v1/interviews/{interviewId}", { params: { path: { interviewId: iv.id } }, body: { version: iv.version, status } })),
    onSettled: refresh,
  });
  const canSchedule = permissions.includes("interviews:schedule");
  const onPanel = iv.interviewers.some((p) => p.userId === me.data?.user.id);
  const mine = iv.feedback.find((f) => f.userId === me.data?.user.id);
  const join = joinOf(iv.location);
  const link = !join && iv.location && /^https?:\/\//.test(iv.location);
  const place = iv.location === TEAMS_LOCATION ? "Microsoft Teams" : iv.location;
  if (editing) return <InterviewForm applicationId={iv.applicationId} interview={iv} permissions={permissions} onDone={() => { setEditing(false); }} />;
  return (
    <article className="interview" aria-label={`${iv.title} with ${iv.candidateName}`}>
      <div className="row spread">
        <div>
          <strong>{iv.title}</strong>{showCandidate && <> with <a href={`#/candidates/${iv.candidateId}`}>{iv.candidateName}</a> for {iv.jobTitle}</>}{" "}
          <span className={`badge ${iv.status}`}>{INTERVIEW_STATUS[iv.status]}</span>
          <div className="muted">
            {formatWhen(iv.startsAt)} · {iv.durationMinutes} min · {INTERVIEW_MODE[iv.mode]}
            {join ? <> · <a className="join-link" href={join.url} target="_blank" rel="noreferrer"><ServiceMark service={join.service} /> Join {SHORT_LABEL[join.service]}</a></>
              : iv.location && <> · {link ? <a href={iv.location} target="_blank" rel="noreferrer">join</a> : place}</>}
          </div>
          <div className="row interview-with"><span className="muted">With {iv.interviewers.map((p) => p.name).join(", ")}</span><div className="part-place" ref={setBeside} /></div>
          {iv.outlookChangedAt && <div className="small muted">Changed in Outlook {formatWhen(iv.outlookChangedAt)}</div>}
        </div>
        <IconActions label={`${iv.title}: actions`}>
          <IconButton label="Add to calendar" tip="Add to your calendar" icon={<CalendarIcon />}
            onClick={() => { void downloadFrom(`/v1/interviews/${iv.id}/calendar.ics`, "interview.ics", "text/calendar"); }} />
          {canSchedule && iv.status === "scheduled" && (
            <>
              <IconButton label="Edit interview" icon={<EditIcon />} onClick={() => { setEditing(true); }} />
              {permissions.includes("emails:send") && <IconButton label="Email candidate" icon={<MailIcon />} onClick={() => { setEmailing(true); }} />}
              <IconSeparator />
              <IconButton label="Mark as done" tip="Done" icon={<CheckIcon />} disabled={setStatus.isPending} onClick={() => { setStatus.mutate("completed"); }} />
              <IconButton label="Did not come" icon={<NotForThisIcon />} disabled={setStatus.isPending} onClick={() => { setStatus.mutate("no_show"); }} />
              <IconButton label="Cancel interview" icon={<CloseIcon />} danger disabled={setStatus.isPending}
                onClick={() => { if (window.confirm(`Cancel "${iv.title}" with ${iv.candidateName}? Its Outlook invitation is cancelled too.`)) setStatus.mutate("cancelled"); }} />
            </>
          )}
        </IconActions>
      </div>
      <ErrorMessage error={setStatus.error} />
      {(canSchedule || onPanel) && permissions.includes("calendars:use") && <InterviewInvitation interview={iv} buttonAt={beside} />}
      {emailing && (
        <EmailComposer permissions={permissions} candidateId={iv.candidateId} applicationId={iv.applicationId} interviewId={iv.id} template="Interview invitation"
          canManageTemplates={permissions.includes("emails.templates:manage")}
          canCreateTemplates={permissions.includes("emails.templates:create")} onDone={() => { setEmailing(false); }} />
      )}
      {iv.instructions && <p className="muted">For the candidate: {iv.instructions}</p>}
      {iv.feedback.map((f) => (
        <p key={f.userId}><strong>{f.name}:</strong> {RECOMMENDATION[f.recommendation]}{f.comments && <>: {f.comments}</>}</p>
      ))}
      {iv.feedbackHidden > 0 && <p className="muted">{iv.feedbackHidden} interviewer(s) gave feedback; you will see it once you give yours.</p>}
      {onPanel && permissions.includes("interviews:feedback") && iv.status !== "cancelled" && (iv.myFeedbackDue || mine) && (
        <FeedbackForm interview={iv} current={mine} onSaved={refresh} buttonAt={beside} />
      )}
    </article>
  );
}

function FeedbackForm({ interview, current, onSaved, buttonAt }: { interview: Interview; current: Interview["feedback"][number] | undefined; onSaved: () => Promise<void>; buttonAt: Place }) {
  const [open, setOpen] = useState(!current);
  const [asked, setAsked] = useState(false); // opened with its button, not because the feedback is due
  const [recommendation, setRecommendation] = useState<Schemas["Recommendation"] | "">(current?.recommendation ?? "");
  const [comments, setComments] = useState(current?.comments ?? "");
  const save = useMutation({
    mutationFn: async () => {
      if (!recommendation) return;
      unwrap(await api.PUT("/v1/interviews/{interviewId}/feedback", {
        params: { path: { interviewId: interview.id } }, body: { recommendation, comments: comments.trim() || null },
      }));
    },
    onSuccess: async () => {
      await onSaved();
      setOpen(false);
    },
  });
  if (!open) return <InPlace at={buttonAt}><button type="button" className="doc-btn" onClick={() => { setAsked(true); setOpen(true); }}><EditIcon /> Edit my feedback</button></InPlace>;
  const form = (
    <form className="feedback" aria-label="Your feedback" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <fieldset className="row">
        <legend>Your recommendation</legend>
        {(Object.keys(RECOMMENDATION) as Schemas["Recommendation"][]).map((r) => (
          <label key={r}><input type="radio" required name={`rec-${interview.id}`} checked={recommendation === r} onChange={() => { setRecommendation(r); }} /> {RECOMMENDATION[r]}</label>
        ))}
      </fieldset>
      <textarea aria-label="Comments" rows={3} placeholder="Comments" value={comments} onChange={(e) => { setComments(e.target.value); }} />
      <button type="submit" disabled={save.isPending}>Save feedback</button>
      <ErrorMessage error={save.error} />
    </form>
  );
  return asked ? <Opened>{form}</Opened> : form;
}
