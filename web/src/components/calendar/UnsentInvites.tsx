// The invites to come that Outlook does not have as they are in HyPlug, above
// the calendar until it does: which ones, why, and a button to send them.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { type Schemas } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { canSendAgain, hasPeople, sendAgain } from "./changes";
import { dateLabel, timeLabel } from "./dates";

type Event = Schemas["CalendarEvent"];
/** Rows shown before "Show all". */
const SHOWN = 3;
/** Sent ones are looked at again after this: one that failed once more is back in the list by then. */
const LOOK_AGAIN = 5000;

/** Marks an invite on the calendar that Outlook does not have as it is in HyPlug. */
export function UnsentMark({ event }: { event: Event }) {
  if (event.syncStatus !== "failed" && event.syncStatus !== "conflict") return null;
  return <span className="calendar-event-unsent" role="img" aria-label="Not in Outlook as it is here" title="Not in Outlook as it is here">!</span>;
}

const when = (event: Event) => `${dateLabel(new Date(event.startsAt))}, ${event.allDay ? "all day" : timeLabel(event.startsAt)}`;
const count = (n: number) => (n === 1 ? "1 upcoming invite" : `${String(n)} upcoming invites`);

export function UnsentInvites({ events, reconnect, canSendInterviews, onOpen }: {
  events: Event[];
  /** Outlook must be connected again before anything can go. */
  reconnect: boolean;
  canSendInterviews: boolean;
  onOpen: (event: Event) => void;
}) {
  const client = useQueryClient();
  const [all, setAll] = useState(false);
  const [going, setGoing] = useState(0);
  const [refused, setRefused] = useState<ReadonlyMap<string, unknown>>(new Map());
  const send = useMutation({
    mutationFn: async (invites: Event[]) => {
      const failed = new Map<string, unknown>();
      for (const invite of invites) { // one that cannot go holds up none of the others
        try { await sendAgain(invite); } catch (error) { failed.set(invite.id, error); }
      }
      setGoing(invites.length - failed.size);
      setRefused(failed);
      if (failed.size > 0) setAll(true); // each says why on its own row
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["calendar"] });
      void client.invalidateQueries({ queryKey: ["interview-outlook-invitation"] });
    },
  });
  useEffect(() => {
    if (!going) return undefined;
    const timer = setTimeout(() => { setGoing(0); void client.invalidateQueries({ queryKey: ["calendar"] }); }, LOOK_AGAIN);
    return () => { clearTimeout(timer); };
  }, [going, client]);

  if (events.length === 0) return going ? <p role="status" className="muted small">On the way to Outlook…</p> : null;
  // What needs a decision (changed on both sides, deleted there) is sent one by one, never with the rest.
  const ready = events.filter((e) => e.syncStatus === "failed" && canSendAgain(e, canSendInterviews));
  const waiting = events.every((e) => e.syncStatus === "pending");
  const busy = (event: Event) => send.isPending && send.variables.includes(event);
  return <section className="panel warning-panel calendar-unsent" aria-label="Invites not in Outlook">
    <div className="calendar-unsent-head">
      <strong>{count(events.length)} {waiting ? (events.length === 1 ? "is waiting for Outlook" : "are waiting for Outlook")
        : events.length === 1 ? "is not in Outlook as it is here" : "are not in Outlook as they are here"}</strong>
      {!reconnect && ready.length > 1 && <button type="button" className="primary small-button" disabled={send.isPending} onClick={() => { send.mutate(ready); }}>
        {ready.length === events.length ? "Send all" : `Send ${String(ready.length)} of ${String(events.length)}`}</button>}
    </div>
    {reconnect && <p className="small">Press Reconnect on your Outlook connection first.</p>}
    <ul>{(all ? events : events.slice(0, SHOWN)).map((event) => <li key={event.id}>
      <div>
        <button type="button" className="calendar-unsent-open" onClick={() => { onOpen(event); }}>{event.title}</button>
        <span className="calendar-unsent-when">{when(event)}</span>
        {refused.has(event.id) ? <ErrorMessage error={refused.get(event.id)} />
          : <span className="calendar-unsent-why">{event.syncError ?? (event.syncStatus === "pending" ? "Waiting for Outlook. It goes out by itself." : "It is not in Outlook yet.")}</span>}
      </div>
      {!reconnect && canSendAgain(event, canSendInterviews) && <button type="button" className={`small-button${hasPeople(event) ? " send-again" : ""}`} aria-label={`Send again: ${event.title}`} disabled={send.isPending}
        onClick={() => { send.mutate([event]); }}>{busy(event) ? "Sending…" : "Send again"}</button>}
    </li>)}</ul>
    {events.length > SHOWN && <button type="button" className="link small" aria-expanded={all} onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${String(events.length)}`}</button>}
  </section>;
}
