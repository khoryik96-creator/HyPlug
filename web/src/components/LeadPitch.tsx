// Pitching one of a lead's candidates to its company (1.283.0): the email
// HyPlug drafted (from a plain template, no AI; it never names them), to one
// of the company's contacts in the usual email window, or copied, for
// LinkedIn or WhatsApp. A person reads, changes and sends it; the lead then
// keeps who was pitched, by whom and when, and is followed up in four days.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { api, ApiError, type Schemas, unwrap } from "../api/client";
import { contactsKey } from "../api/keys";
import { CloseIcon, IconButton } from "./ActionIcons";
import { EmailComposer } from "./EmailComposer";
import { ErrorMessage } from "./ErrorMessage";
import { jobLeadsKey } from "./LeadRow";
import { ownCancel } from "./ownCancel";
import { archiveKey, todayKey } from "./today/todayModel";
import "./lead-pitch.css";

type Contact = Schemas["ContactSummary"];
const COPY = "copy";

/** The contacts an email can go to: those who work there and have an address, HR first. */
export function toWriteTo(contacts: Contact[]): Contact[] {
  const able = contacts.filter((c) => c.email && c.status === "active");
  return [...able.filter((c) => c.role === "hr"), ...able.filter((c) => c.role !== "hr")];
}

export function LeadPitch({ lead, candidateId, before = "", onFindHR, onClose }: {
  lead: { id: string; title: string; companyName: string }; candidateId: string;
  /** Said when they were pitched to this company already ("": they were not). */
  before?: string;
  /** Find HR beside the lead; without it, the lead opens with it. */
  onFindHR?: (() => void) | undefined; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const permissions = me.data?.permissions ?? [];
  const drafted = useQuery({
    queryKey: ["lead-pitch-draft", lead.id, candidateId], staleTime: Infinity, gcTime: 0, retry: false,
    queryFn: async () => unwrap(await api.GET("/v1/job-leads/{jobLeadId}/pitch-draft", { params: { path: { jobLeadId: lead.id }, query: { candidateId } } })),
  });
  const draft = drafted.data;
  const companyId = draft?.companyId;
  const canContacts = permissions.includes("contacts:read");
  const contacts = useQuery({
    queryKey: [...contactsKey, "company", companyId], enabled: canContacts && !!companyId,
    queryFn: async () => unwrap(await api.GET("/v1/contacts", { params: { query: { companyId: companyId ?? "", limit: 100 } } })).items,
  });
  const canSend = permissions.includes("emails:send");
  const people = canSend ? toWriteTo(contacts.data ?? []) : [];
  const [chosen, setChosen] = useState("");
  const to = chosen === COPY ? undefined : people.find((c) => c.id === chosen) ?? people[0];

  // Once it went out: kept on the lead. Not kept (the connection, say), it says so and offers again: it was sent.
  const note = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/job-leads/{jobLeadId}/pitches", { params: { path: { jobLeadId: lead.id } }, body: { candidateId } })),
    onSuccess: async () => {
      onClose();
      await Promise.all([jobLeadsKey, todayKey, archiveKey].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<(() => void) | null>(null); // closing keeps what was written, as the email window's Cancel does
  const close = () => { (closeRef.current ?? onClose)(); };
  const [sent, setSent] = useState(false);
  const went = useRef(false); // as sent, for the email window's own closing after it
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);
  const findHR = () => {
    onClose();
    if (onFindHR) onFindHR();
    else window.location.hash = `#/leads?lead=${encodeURIComponent(lead.id)}&hr=1`;
  };
  const off = drafted.error instanceof ApiError ? drafted.error.details.jobId : undefined;
  const ready = draft && me.data && !(canContacts && companyId && contacts.isPending);
  return createPortal(
    <dialog ref={dialog} className="panel lead-pitch" aria-labelledby="lead-pitch-title" onCancel={(e) => { if (ownCancel(e)) close(); }}>
      <div className="row spread">
        <h3 id="lead-pitch-title">Pitch {draft?.candidateName ?? "a candidate"} to {lead.companyName}</h3>
        <IconButton label="Close" icon={<CloseIcon />} onClick={close} />
      </div>
      <p className="muted small">For {lead.title}. The message does not name them: read it, change it, and send it yourself.</p>
      {before && !sent && <p className="warning" role="status">{before}</p>}
      <ErrorMessage error={drafted.error ?? me.error ?? contacts.error} />
      {typeof off === "string" && <p className="small"><a href={`#/jobs/${off}`} onClick={onClose}>Open the job</a></p>}
      {!ready && !drafted.error && !me.error && <p className="muted small">Writing it…</p>}
      {sent && !note.error && <p className="muted small" role="status">Sent. Noting it on the lead…</p>}
      {sent && note.error && (
        <div className="lead-pitch-kept">
          <ErrorMessage error={note.error} />
          <p className="small">The message went out, but the lead does not say so yet.</p>
          <button type="button" className="primary" disabled={note.isPending} onClick={() => { note.mutate(); }}>Note it on the lead</button>
        </div>
      )}
      {ready && !sent && (
        <>
          {people.length > 0 && (
            <label className="field lead-pitch-to">Send to
              <select value={to?.id ?? COPY} onChange={(e) => { setChosen(e.target.value); }}>
                {people.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.title ? `, ${c.title}` : ""} · {c.email}</option>)}
                <option value={COPY}>Another way (copy the message)</option>
              </select>
            </label>
          )}
          {to ? (
            <EmailComposer key={to.id} permissions={permissions} contactId={to.id} defaultTo={to.email ?? ""}
              start={{ subject: draft.subject, body: draft.body.replace(/^Hi,/, "Hi [First name],") }}
              people={[{ candidateId, name: draft.candidateName, profile: null }]}
              onSent={() => { went.current = true; closeRef.current = null; setSent(true); note.mutate(); }} onDone={() => { if (!went.current) onClose(); }} closeRef={closeRef}
              canManageTemplates={permissions.includes("emails.templates:manage")} canCreateTemplates={permissions.includes("emails.templates:create")} />
          ) : (
            <ToCopy body={`${draft.body}\n${me.data.user.name}`} why={!canSend ? "Your role cannot send emails from HyPlug: copy the message, and send it another way."
              : !canContacts ? `Your role cannot see the contacts at ${lead.companyName}: copy the message, and send it another way.`
                : contacts.error ? `The contacts at ${lead.companyName} did not load: close this and try again, or send it another way.`
                  : people.length === 0 ? `No one at ${lead.companyName} has an email in HyPlug yet. Find HR, or send it another way.` : ""}
              onFindHR={canSend && canContacts && permissions.includes("companies:read") ? findHR : undefined}
              busy={note.isPending} error={note.error} onSent={() => { note.mutate(); }} />
          )}
        </>
      )}
    </dialog>,
    document.body,
  );
}

/** The message to send another way: copied, then marked as sent. */
function ToCopy({ body: drafted, why, onFindHR, busy, error, onSent }: {
  body: string;
  /** Why it is not an email from here ("": they chose another way). */
  why: string;
  onFindHR: (() => void) | undefined; busy: boolean; error: unknown; onSent: () => void;
}) {
  const findFirst = why ? onFindHR : undefined;
  const [body, setBody] = useState(drafted);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied("yes");
    } catch {
      setCopied("no"); // the browser refused the clipboard
    }
  };
  return (
    <div className="lead-pitch-copy">
      {why && <p className="small">{why}</p>}
      <label className="field">Message
        <textarea rows={Math.min(20, drafted.split("\n").length + 2)} value={body} onChange={(e) => { setBody(e.target.value); setCopied(""); }} />
      </label>
      <div className="row">
        {findFirst && <button type="button" className="primary" onClick={findFirst}>Find HR</button>}
        <button type="button" className={findFirst ? "secondary" : "primary"} onClick={() => { void copy(); }}>{copied === "yes" ? "Copied" : "Copy"}</button>
        <button type="button" className="secondary" disabled={busy} title="Keeps it on the lead, and reminds you in four days" onClick={onSent}>I sent it</button>
      </div>
      {copied === "no" && <p className="error small" role="alert">Could not copy: select the message and copy it.</p>}
      <ErrorMessage error={error} />
    </div>
  );
}
