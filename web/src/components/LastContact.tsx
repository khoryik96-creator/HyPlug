// The last contact with a candidate (1.186.0, "Where they are now"): how and
// when they were last reached, and by whom. The candidate page shows it under
// their status and its "since" line; WhereNow shows it elsewhere. Only how
// each note and email went (no subject or message), as the viewer may read.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Candidate, type Permission, unwrap } from "../api/client";
import { candidateEmailsKey, notesKey } from "../api/keys";
import { timeAgo } from "../labels";
import { type Contact, justQueued, lastContact } from "./whereNowRules";

const QUEUED_LOOK_AGAIN = 3000; // ms

/** The last contact with them, from the notes and emails the viewer may read; null when none. */
export function useLastContact(c: { id: string; email?: string | null; altEmail?: string | null }, permissions: Permission[]): Contact | null {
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
  return lastContact(notes.data?.items, emails.data, [c.email, c.altEmail]);
}

export function ContactLine({ contact, now }: { contact: Contact; now: number }) {
  return <p className="now-contact">Last contact: {contact.kind} {timeAgo(contact.at, now)}{contact.by && `, by ${contact.by}`}</p>;
}

export function LastContact({ candidate, permissions, now: given }: {
  candidate: Candidate; permissions: Permission[];
  /** The time to count from (tests); else when the page opened. */
  now?: number;
}) {
  const [opened] = useState(() => Date.now());
  const contact = useLastContact(candidate, permissions);
  return contact ? <ContactLine contact={contact} now={given ?? opened} /> : null;
}
