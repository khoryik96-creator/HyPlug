// Follow-ups that run themselves (1.180.0): the leads whose follow-up day has
// come (marking a lead contacted sets it four days on), each with a drafted
// note to read, change and send: to one of the company's contacts by email,
// or copied (for LinkedIn). Sent sets the next four days on (none after the
// third); Later moves it two days; Stop ends the follow-ups. On Leads › Today,
// and in short on the dashboard.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { jobLeadsKey } from "./LeadRow";
import "./lead-follow-ups.css";

type FollowUp = Schemas["LeadFollowUp"];

export const leadFollowUpsKey = [...jobLeadsKey, "follow-ups"] as const;

const DAY_MS = 86_400_000;

/** When the company was last written to, in words. */
export function sinceLine(f: FollowUp, now: number): string {
  if (!f.since) return f.nudges === 0 ? "Contacted" : "Followed up";
  const days = Math.max(0, Math.round((now - Date.parse(f.since)) / DAY_MS));
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${String(days)} days ago`;
  return `${f.nudges === 0 ? "Contacted" : "Last followed up"} ${when}`;
}

/** A day so many days after another (YYYY-MM-DD). */
export function daysAfter(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** A mailto: link with the note in it (the address as it is: some mail programs do not decode %40). */
export function mailto(to: string, subject: string, body: string): string {
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Which follow-up this is: "follow-up 2 of 3", or past the three set ("follow-up 4", a day set by hand). */
export function followUpCount(nudges: number): string {
  return nudges < 3 ? `follow-up ${String(nudges + 1)} of 3` : `follow-up ${String(nudges + 1)}`;
}

export function useLeadFollowUps(on = true) {
  return useQuery({
    queryKey: leadFollowUpsKey,
    queryFn: async () => unwrap(await api.GET("/v1/job-leads/follow-ups")),
    enabled: on,
  });
}

function FollowUpCard({ f, day, canManage, canContacts }: { f: FollowUp; day: string; canManage: boolean; canContacts: boolean }) {
  const queryClient = useQueryClient();
  const l = f.lead;
  const named = `${l.title} at ${l.companyName}`;
  const [subject, setSubject] = useState(f.draft.subject);
  const [body, setBody] = useState(f.draft.body);
  const [to, setTo] = useState("");
  const [now] = useState(() => Date.now());
  const contacts = useQuery({
    queryKey: ["contacts", "of-company", l.companyId],
    queryFn: async () => unwrap(await api.GET("/v1/contacts", { params: { query: { companyId: l.companyId ?? "", limit: 50 } } })).items,
    enabled: canContacts && !!l.companyId,
  });
  const withEmail = (contacts.data ?? []).filter((c) => c.email);
  const address = to || withEmail[0]?.email || "";
  const refresh = async () => { await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); };
  const sent = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/job-leads/{jobLeadId}/nudges", { params: { path: { jobLeadId: l.id } }, body: { version: l.version } })),
    onSettled: refresh,
  });
  const move = useMutation({
    mutationFn: async (followUpOn: string | null) =>
      unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: l.id } }, body: { version: l.version, followUpOn } })),
    onSettled: refresh,
  });
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${body}`);
      setCopied("yes");
    } catch {
      setCopied("no"); // the browser refused the clipboard
    }
  };
  const busy = sent.isPending || move.isPending;
  return (
    <li className="follow-up panel" aria-label={`Follow-up: ${named}`}>
      <div className="follow-up-head">
        <a className="follow-up-title" href={`#/leads?lead=${encodeURIComponent(l.id)}`}>{l.title}</a>
        <span className="follow-up-company">{l.companyName}</span>
        <span className="muted small">{sinceLine(f, now)} · {followUpCount(f.nudges)}</span>
      </div>
      <label className="follow-up-field small">Subject
        <input value={subject} onChange={(e) => { setSubject(e.target.value); }} />
      </label>
      <label className="follow-up-field small">Note
        <textarea rows={8} value={body} onChange={(e) => { setBody(e.target.value); }} />
      </label>
      <div className="follow-up-acts">
        {withEmail.length > 1 && (
          <select aria-label={`Who to write to: ${named}`} value={address} onChange={(e) => { setTo(e.target.value); }}>
            {withEmail.map((c) => <option key={c.id} value={c.email ?? ""}>{c.fullName} · {c.email}</option>)}
          </select>
        )}
        {address
          ? <a className="button" href={mailto(address, subject, body)}>Email {withEmail.length === 1 ? withEmail[0]?.fullName : ""}</a>
          : <span className="muted small">{l.companyId ? "No contact with an email at this company yet." : "Link the lead to a company to email its contacts."}</span>}
        <button type="button" className="secondary" onClick={() => { void copy(); }}>{copied === "yes" ? "Copied" : "Copy"}</button>
        {copied === "no" && <span className="error small" role="alert">Could not copy: select the note and copy it.</span>}
        {canManage && (
          <>
            <button type="button" disabled={busy} onClick={() => { sent.mutate(); }} aria-label={`Sent: ${named}`}>Sent</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { move.mutate(daysAfter(day, 2)); }}
              aria-label={`Later: ${named}`}>In 2 days</button>
            <button type="button" className="link" disabled={busy} onClick={() => { move.mutate(null); }} aria-label={`Stop following up: ${named}`}>Stop</button>
          </>
        )}
      </div>
      <ErrorMessage error={sent.error ?? move.error} />
    </li>
  );
}

/** Leads › Today: the follow-ups due, each to send. */
export function LeadFollowUps({ permissions }: { permissions: Permission[] }) {
  const due = useLeadFollowUps();
  const items = due.data?.items ?? [];
  if (due.error) return <ErrorMessage error={due.error} />;
  if (!due.data || items.length === 0) return null;
  return (
    <section className="lead-follow-ups" aria-label="Follow-ups due">
      <h3>Follow-ups due <span className="muted">({items.length})</span></h3>
      <p className="muted small">No reply since you wrote: each has a note drafted for you. Read it, change it, send it, then press Sent.</p>
      <ol className="follow-up-list">
        {items.map((f) => (
          <FollowUpCard key={`${f.lead.id}-${String(f.lead.version)}`} f={f} day={due.data.day}
            canManage={permissions.includes("leads:manage")} canContacts={permissions.includes("contacts:read")} />
        ))}
      </ol>
    </section>
  );
}

/** On the dashboard: the follow-ups due, in short, opening Leads › Today. */
export function LeadFollowUpsDue() {
  const due = useLeadFollowUps();
  const items = due.data?.items ?? [];
  const [now] = useState(() => Date.now());
  return (
    <section className="panel lead-follow-ups-due" aria-label="Lead follow-ups">
      <h3>Lead follow-ups</h3>
      <ErrorMessage error={due.error} />
      {due.data && items.length === 0 && <p className="muted small">None due today.</p>}
      {items.length > 0 && (
        <>
          <ul>
            {items.slice(0, 5).map((f) => (
              <li key={f.lead.id}><strong>{f.lead.title}</strong> · {f.lead.companyName} <span className="muted small">{sinceLine(f, now)}</span></li>
            ))}
          </ul>
          <a href="#/leads/today">{items.length === 1 ? "Send the follow-up" : `Send the ${String(items.length)} follow-ups`} (drafted for you)</a>
        </>
      )}
    </section>
  );
}
