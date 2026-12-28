// An interview's Outlook invitation, on the interview's card: where it stands
// (and, where Outlook does not have it as it is here, why, with a button that
// sends it again), and what is chosen with the first one.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { applicationInterviewsKey, interviewsKey } from "../api/keys";
import { splitLocation } from "./calendar/meeting";
import { ErrorMessage } from "./ErrorMessage";
import { InPlace, Opened, type Place } from "./Place";

type Interview = Schemas["Interview"];
type Invitation = Schemas["InterviewInvitation"];
const labels: Record<Invitation["status"], string> = {
  none: "Not sent", pending: "Waiting for Outlook", sent: "Sent in Outlook",
  failed: "Not in Outlook as it is here", conflict: "Not in Outlook as it is here", cancelled: "Cancelled in Outlook",
};
const responses: Record<NonNullable<Invitation["candidateResponse"]>, string> = {
  not_responded: "Awaiting response", accepted: "Accepted", tentative: "Tentative", declined: "Declined",
};

export function InterviewInvitation({ interview, buttonAt }: { interview: Interview; buttonAt?: Place }) {
  const [open, setOpen] = useState(false);
  const [teams, setTeams] = useState(() => { const w = splitLocation(interview.location); return w.online === "teams" && !w.link; }); // chosen when it was scheduled
  const [minutes, setMinutes] = useState(15);
  const [candidateReminder, setCandidateReminder] = useState(false);
  const [now] = useState(() => Date.now());
  const client = useQueryClient();
  const known = interview.invitation; // as the list has it: when that changes, what was read before is no longer shown
  const key = ["interview-outlook-invitation", interview.id, interview.version, known?.status];
  const params = { path: { interviewId: interview.id } };
  const invite = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await api.GET("/v1/interviews/{interviewId}/outlook-invitation", { params })),
    enabled: (q) => open || (q.state.data ?? known)?.status === "pending", // on its way: looked at until Outlook answers
    refetchInterval: (q) => {
      const state = q.state.data;
      if (state?.status === "pending") return 3000;
      return open && state?.status === "sent" ? 15000 : false;
    },
  });
  const send = useMutation({
    mutationFn: async (first: boolean) => unwrap(await api.POST("/v1/interviews/{interviewId}/outlook-invitation", {
      params,
      // Sent again, it keeps its own Teams meeting and reminders: they are chosen with the first one.
      body: first ? { version: interview.version, teams: Boolean(row?.teamsAvailable) && teams, reminderMinutes: minutes, candidateReminder: candidateReminder || undefined }
        : { version: interview.version, teams: false, reminderMinutes: 15 },
    })),
    onSuccess: (sent) => {
      client.setQueryData(key, sent);
      for (const queryKey of [key, interviewsKey, applicationInterviewsKey(interview.applicationId), ["calendar"]]) void client.invalidateQueries({ queryKey });
    },
  });
  const reminder = useMutation({
    mutationFn: async (enabled: boolean) => unwrap(await api.PUT("/v1/interviews/{interviewId}/outlook-reminder", {
      params, body: { version: interview.version, enabled },
    })),
    onSuccess: (saved) => { client.setQueryData(key, saved); },
  });
  const row = invite.data;
  const state = row ?? known;
  // Said until it is over: an interview to come, or one cancelled whose candidate has not been told.
  const current = interview.status === "cancelled" || interview.status === "scheduled" && Date.parse(interview.startsAt) > now;
  const stuck = current && (state?.status === "failed" || state?.status === "conflict");
  return <>
    <InPlace at={buttonAt}><div className="row">
      <button type="button" className="link" aria-expanded={open} onClick={() => { setOpen(!open); }}>Outlook invitation</button>
      {state && (current || state.status === "sent" || state.status === "cancelled") && <span className={`small ${stuck ? "warning" : "muted"}`} role="status">{labels[state.status]}</span>}
      {row?.candidateResponse && row.status !== "cancelled" && <span className="badge">{responses[row.candidateResponse]}</span>}
      {row?.joinUrl && <a href={row.joinUrl} target="_blank" rel="noreferrer">Join Teams</a>}
    </div></InPlace>
    {stuck && <div className="interview-unsent">
      <span className="warning small">{state.issue ?? "The candidate does not have it as it is here."}</span>
      {state.canSend && <button type="button" className="small-button send-again" disabled={send.isPending} onClick={() => { send.mutate(false); }}>
        {send.isPending ? "Sending…" : interview.status === "cancelled" ? "Send the cancellation again" : "Send again"}</button>}
    </div>}
    {!open && <ErrorMessage error={send.error} />}
    {open && <Opened><section className="panel" aria-label="Outlook invitation">
      {invite.isPending && <p className="muted">Loading Outlook invitation…</p>}
      <ErrorMessage error={invite.error ?? send.error ?? reminder.error} />
      {row?.issue && !stuck && <p className="small muted">{row.issue}</p>}
      {row?.canManageReminder && <label className="small"><input type="checkbox" checked={row.candidateReminder === true} disabled={reminder.isPending}
        onChange={(event) => { reminder.mutate(event.target.checked); }} /> Email candidate a day before</label>}
      {row?.canSend && <div className="small">To {row.recipient}</div>}
      {row?.canSend && row.status === "none" && <form className="form-grid" onSubmit={(event) => { event.preventDefault(); send.mutate(true); }}>
        <small className="full muted">Outlook sends an update or cancellation when you change the interview.</small>
        {row.teamsAvailable && <label className="full"><input type="checkbox" checked={teams} onChange={(event) => { setTeams(event.target.checked); }} /> Microsoft Teams meeting</label>}
        <label>Outlook reminder
          <select value={minutes} onChange={(event) => { setMinutes(Number(event.target.value)); }}>
            <option value={0}>Off</option>
            <option value={15}>15 minutes before</option>
            <option value={30}>30 minutes before</option>
            <option value={60}>1 hour before</option>
            <option value={1440}>1 day before</option>
          </select>
        </label>
        {Date.parse(interview.startsAt) > now + 3600000 && <label className="full">
          <input type="checkbox" checked={candidateReminder} onChange={(event) => { setCandidateReminder(event.target.checked); }} /> Email candidate a day before
        </label>}
        <div className="full"><button className="primary" type="submit" disabled={send.isPending}>Send Outlook invitation</button></div>
      </form>}
      {row?.status === "none" && !row.canSend && !row.issue && <p className="small muted">No Outlook invitation sent.</p>}
    </section></Opened>}
  </>;
}
