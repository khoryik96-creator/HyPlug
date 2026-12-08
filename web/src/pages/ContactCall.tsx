import { useQuery } from "@tanstack/react-query";

import { api, type Permission, unwrap } from "../api/client";
import { contactKey } from "../api/keys";
import { type CallList, useCallItems } from "../components/CallItems";
import { CallNoteForm } from "../components/CallNoteForm";
import { ErrorMessage } from "../components/ErrorMessage";
import { useTabName } from "../components/openRecords";

/** The calls and meetings with a client's contact, each written up in its sections from Settings › Dropdowns. */
export const CONTACT_CALLS = {
  bd: { kind: "bd_call", list: "contact_bd_call", label: "Business development call", what: "call" },
  update: { kind: "update_call", list: "contact_update_call", label: "Update call", what: "call" },
  meeting: { kind: "client_meeting", list: "contact_client_meeting", label: "Client meeting", what: "meeting" },
} as const satisfies Record<string, { kind: "bd_call" | "update_call" | "client_meeting"; list: CallList; label: string; what: string }>;
export type ContactCallType = keyof typeof CONTACT_CALLS;

export function ContactCall({ contactId, type, permissions }: { contactId: string; type: ContactCallType; permissions: Permission[] }) {
  const contact = useQuery({
    queryKey: contactKey(contactId),
    queryFn: async () => unwrap(await api.GET("/v1/contacts/{contactId}", { params: { path: { contactId } } })),
  });
  useTabName(`#/contacts/${contactId}`, contact.data?.fullName); // opened here first, its tab is named too
  const call = CONTACT_CALLS[type];
  useCallItems(call.list); // the company's sections load with the page, before a call can be sorted into them
  const c = contact.data;
  if (!c) return contact.error ? <ErrorMessage error={contact.error} /> : <p className="muted">Loading…</p>;
  return (
    <main className="roomy">
      <a href={`#/contacts/${contactId}`}>← {c.fullName}</a>
      <h2>{call.label}: {c.fullName}{c.companyName ? <span className="muted"> · {c.companyName}</span> : null}</h2>
      <CallNoteForm key={type} subjectType="contact" subjectId={contactId} kind={call.kind} list={call.list}
        label={call.label} saveLabel={`Save the ${call.label.toLowerCase()}`}
        keptLine={`${call.label}: the whole ${call.what} is kept as a sensitive note.`} permissions={permissions} />
    </main>
  );
}
