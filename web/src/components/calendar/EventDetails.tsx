import { useMutation } from "@tanstack/react-query";
import { type Schemas } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { act, canSendAgain, hasPeople, sendAgain } from "./changes";
import { ServiceMark } from "./Composer";
import { dateLabel, timeLabel } from "./dates";
import { joinOf, SHORT_LABEL } from "./meeting";

/** The most people HyPlug keeps of an appointment made in Outlook (maxEventAttendees in the calendars module). */
const OUTLOOK_PEOPLE = 100;

/** The notes, with a page of HyPlug's in them (the candidate a reminder is about) as a link to it. */
function withLinks(notes: string, onOpen: () => void) {
  const home = `${window.location.origin}/`;
  return notes.split(/(\s+)/).map((word, i) => (word.startsWith(`${home}#/`)
    ? <a key={i} href={word.slice(home.length)} onClick={onOpen}>Open in HyPlug</a> : word));
}

/** canSendInterviews: an interview's invitation can be sent again from here (interviews:schedule). */
export function EventDetails({ event, onClose, onEdit, onChanged, canSendInterviews = false }: {
  event: Schemas["CalendarEvent"]; onClose: () => void; onEdit: () => void; onChanged: () => void; canSendInterviews?: boolean;
}) {
  const join = joinOf(event.location);
  const action = useMutation({ mutationFn: async (kind: "cancel" | "send") => { await (kind === "cancel" ? act(event, "cancel") : sendAgain(event)); }, onSuccess: onChanged });
  return <section className="panel calendar-detail" role="dialog" aria-modal="true" aria-label="Appointment details">
    <div className="calendar-heading"><span className="badge">{event.source === "local" ? "Appointment" : event.source === "interview_invitation" ? "Interview invitation" : event.source}</span><button autoFocus onClick={onClose}>Close</button></div>
    <h3>{event.title}</h3>{event.status === "cancelled" && <p className="warning">Cancelled in HyPlug; Outlook cancellation is awaiting confirmation.</p>}<p>{dateLabel(new Date(event.startsAt))} · {event.allDay ? "All day" : `${timeLabel(event.startsAt)} – ${timeLabel(event.endsAt)}`}</p>
    {event.location && <p>{event.location}</p>}
    {!event.joinUrl && join && <p><a className="button primary join-link" href={join.url} target="_blank" rel="noreferrer"><ServiceMark service={join.service} /> Join {SHORT_LABEL[join.service]}</a></p>}
    {event.notes && <p className="calendar-notes">{withLinks(event.notes, onClose)}</p>}
    {event.source === "outlook" && event.attendees.length >= OUTLOOK_PEOPLE && <p className="muted small">The first {OUTLOOK_PEOPLE} people (Outlook has everyone):</p>}
    {event.attendees.length > 0 && <p className="muted small">{event.attendees.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(", ")}</p>}
    {event.outlookChangedAt && <p className="small muted">Changed in Outlook {dateLabel(new Date(event.outlookChangedAt))} {timeLabel(event.outlookChangedAt)}</p>}
    {event.syncStatus === "pending" && <p role="status" className="muted">Waiting for Outlook. It goes out by itself.</p>}
    {event.syncError && <p className="warning" role="alert">{event.syncError}</p>}
    <ErrorMessage error={action.error}/>
    <div className="row">
      {event.editable && <button onClick={onEdit}>Edit</button>}
      {event.joinUrl && <a className="button primary" href={event.joinUrl} target="_blank" rel="noreferrer">Join meeting</a>}
      {event.webUrl && <a className="button" href={event.webUrl} target="_blank" rel="noreferrer">Open in Outlook</a>}
      {canSendAgain(event, canSendInterviews) && <button className={hasPeople(event) ? "send-again" : undefined} disabled={action.isPending} title="Outlook gets it as it is in HyPlug, and so do its people" onClick={() => { action.mutate("send"); }}>Send again</button>}
      {event.editable && <button disabled={action.isPending} onClick={() => { if (window.confirm(event.attendees.length ? "Cancel this appointment and send cancellations to its attendees?" : "Cancel this appointment?")) action.mutate("cancel"); }}>Cancel appointment</button>}
    </div>
    {event.source === "interview_invitation" && <p className="small muted">Changes made in Outlook are taken into the interview on the next refresh. Cancel it in HyPlug.</p>}
    {(event.source === "interview" || event.source === "booking") && <p className="small muted">Change this meeting in its HyPlug interview or booking link.</p>}
  </section>;
}
