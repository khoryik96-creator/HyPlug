// A meeting invitation in the reading pane, as Outlook shows it: the
// meeting's title, when (in the reader's own time zone), where and who
// organises it, then Accept, Tentative and Decline, with a note for the
// organiser if wanted. Once answered it says so, with Change response. The
// answer goes through the person's Outlook calendar, which then refreshes.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { BuildingIcon, CalendarIcon, CheckIcon, ClockIcon, CloseIcon, PersonIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import "./outlook-meeting.css";

type Meeting = Schemas["OutlookMeeting"];
type Answer = Schemas["OutlookInvitationAnswer"]["answer"];
type Body = Schemas["OutlookMessageBody"];

function parts(date: Date, options: Intl.DateTimeFormatOptions, timeZone?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { ...options, timeZone }).formatToParts(date)) out[p.type] = p.value;
  return out;
}

/** "Tue 22 Dec 2026", the same in every browser. */
function day(date: Date, timeZone?: string): string {
  const p = parts(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }, timeZone);
  return `${p.weekday ?? ""} ${p.day ?? ""} ${p.month ?? ""} ${p.year ?? ""}`;
}

/** "10:30" and "AM". */
function clock(date: Date, timeZone?: string): [string, string] {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone }).formatToParts(date)) p[x.type] = x.value;
  return [`${p.hour ?? ""}:${p.minute ?? ""}`, (p.dayPeriod ?? "").toUpperCase()];
}

/** When the meeting is, as Outlook says it: "Tue 22 Dec 2026, 10:30–11:30 AM"; an all-day one by its days. */
export function meetingWhen(m: Pick<Meeting, "start" | "end" | "allDay">, timeZone?: string): string {
  const start = new Date(m.start);
  const end = new Date(m.end);
  if (m.allDay) {
    const last = new Date(Math.max(start.getTime(), end.getTime() - 86_400_000)); // end is the day after its last
    const first = day(start, "UTC");
    return first === day(last, "UTC") ? `${first}, all day` : `${first} – ${day(last, "UTC")}, all day`;
  }
  const [from, fromPeriod] = clock(start, timeZone);
  const [to, toPeriod] = clock(end, timeZone);
  if (day(start, timeZone) !== day(end, timeZone)) return `${day(start, timeZone)}, ${from} ${fromPeriod} – ${day(end, timeZone)}, ${to} ${toPeriod}`;
  return fromPeriod === toPeriod ? `${day(start, timeZone)}, ${from}–${to} ${toPeriod}` : `${day(start, timeZone)}, ${from} ${fromPeriod}–${to} ${toPeriod}`;
}

const ANSWERED: Record<string, string> = { accepted: "You accepted", tentative: "You tentatively accepted", declined: "You declined" };
const BUTTONS: { answer: Answer; given: Meeting["response"]; label: string; icon: ReactNode }[] = [
  { answer: "accept", given: "accepted", label: "Accept", icon: <CheckIcon /> },
  { answer: "tentative", given: "tentative", label: "Tentative", icon: <span className="outlook-meeting-maybe" aria-hidden="true">?</span> },
  { answer: "decline", given: "declined", label: "Decline", icon: <CloseIcon /> },
];

/** A place to look up on a map (not an online meeting or a link). */
function mappable(location: string): boolean {
  return location !== "" && !/^https?:|teams|zoom|google meet|webex|online/i.test(location);
}

export function OutlookMeetingCard({ messageId, meeting, timeZone }: { messageId: string; meeting: Meeting; timeZone?: string }) {
  const client = useQueryClient();
  const [changing, setChanging] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const send = useMutation({
    mutationFn: async (answer: Answer) => unwrap(await api.POST("/v1/outlook/messages/{messageId}/invitation", {
      params: { path: { messageId } }, body: note.trim() ? { answer, comment: note.trim() } : { answer },
    })),
    onSuccess: (now) => {
      client.setQueryData<Body>(["outlook", "body", messageId], (old) => (old ? { ...old, meeting: now } : old));
      void client.invalidateQueries({ queryKey: ["calendar"] });
      setChanging(false);
      setNoteOpen(false);
      setNote("");
    },
  });
  const cancelled = meeting.kind === "cancellation" || meeting.cancelled;
  const answered = ANSWERED[meeting.response];
  // Outlook takes a declined meeting out of the calendar: nothing is left to answer again.
  const canAnswer = meeting.kind === "request" && !cancelled && meeting.inCalendar && meeting.response !== "organizer" && meeting.response !== "declined";
  const asking = canAnswer && (!answered || changing);
  const organizer = meeting.organizer;
  return <section className={`outlook-meeting${cancelled ? " cancelled" : ""}`} aria-label={cancelled ? "Cancelled meeting" : "Meeting invitation"}>
    <span className="outlook-meeting-badge" aria-hidden="true"><CalendarIcon /></span>
    <div className="outlook-meeting-main">
      <strong className="outlook-meeting-title">{cancelled && "Cancelled: "}{meeting.title || "(No title)"}</strong>
      <div className="outlook-meeting-line"><ClockIcon /> <span>{meetingWhen(meeting, timeZone)}</span></div>
      {meeting.location && <div className="outlook-meeting-line"><BuildingIcon /> <span>{meeting.location}</span>
        {mappable(meeting.location) && <a className="outlook-meeting-map" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meeting.location)}`}
          target="_blank" rel="noreferrer noopener">Get directions</a>}
      </div>}
      {organizer && <div className="outlook-meeting-line muted"><PersonIcon /> <span>Organiser: {organizer.name || organizer.address}</span></div>}
      {cancelled && <p className="outlook-meeting-status">The organiser cancelled this meeting.</p>}
      {!cancelled && meeting.kind === "request" && meeting.response === "organizer" && <p className="outlook-meeting-status">You organise this meeting.</p>}
      {!cancelled && meeting.kind === "request" && !meeting.inCalendar && !answered && <p className="outlook-meeting-status">This meeting is no longer in your calendar.</p>}
      {answered && !asking && <p className="outlook-meeting-status answered" role="status">
        <CheckIcon /> {answered}.
        {canAnswer && <button type="button" className="link" onClick={() => { setChanging(true); send.reset(); }}>Change response</button>}
      </p>}
      {asking && <>
        <div className="outlook-meeting-actions" role="group" aria-label="Respond to the invitation">
          {BUTTONS.map((b) => <button key={b.answer} type="button" className={`doc-btn outlook-meeting-${b.answer}`} disabled={send.isPending}
            aria-busy={send.isPending && send.variables === b.answer} aria-pressed={changing ? meeting.response === b.given : undefined} onClick={() => { send.mutate(b.answer); }}>
            {send.isPending && send.variables === b.answer ? <span className="outlook-meeting-spinner" aria-hidden="true" /> : b.icon} {b.label}
          </button>)}
          {!noteOpen && <button type="button" className="link" disabled={send.isPending} onClick={() => { setNoteOpen(true); }}>Add a note</button>}
          {changing && <button type="button" className="link" disabled={send.isPending} onClick={() => { setChanging(false); send.reset(); }}>Keep my answer</button>}
        </div>
        {noteOpen && <label className="field outlook-meeting-note">Note to the organiser (optional)
          <textarea rows={2} maxLength={1000} value={note} disabled={send.isPending} onChange={(e) => { setNote(e.target.value); }} />
        </label>}
        {send.isPending && <p className="muted" role="status">Sending your answer to Outlook…</p>}
      </>}
      <ErrorMessage error={send.error} />
    </div>
  </section>;
}
