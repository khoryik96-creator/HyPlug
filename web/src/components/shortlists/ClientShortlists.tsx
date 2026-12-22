// A job's client shortlist links: whether the client opened each, their
// answer and comment for each candidate, and revoking a link. A new link
// starts with the candidates at Submitted (or those chosen on the pipeline).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { clientShortlistsKey } from "../../api/keys";
import { formatWhen } from "../../labels";
import { ErrorMessage } from "../ErrorMessage";
import { useJobStages } from "../stages/columns";
import { ClientLinkForm, type LinkCandidate } from "./ClientLinkForm";

type Link = Schemas["ClientShortlist"];

const STATUS: Record<Schemas["ClientShortlistStatus"], string> = { open: "Open", expired: "Expired", revoked: "Revoked" };
const ANSWER: Record<Schemas["ClientShortlistDecision"], string> = { approved: "✓ Approved", rejected: "✕ Rejected", question: "? Question" };
const WAS: Record<Schemas["ClientShortlistDecision"], string> = { approved: "approved", rejected: "rejected", question: "a question" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** How many of a link's candidates the client has answered, in words. */
export function answeredText(l: Link): string {
  const yes = l.candidates.filter((c) => c.decision === "approved").length;
  const no = l.candidates.filter((c) => c.decision === "rejected").length;
  const asked = l.candidates.filter((c) => c.decision === "question").length;
  if (yes + no + asked === 0) return "No answers yet";
  const waiting = l.candidates.length - yes - no - asked;
  return [yes > 0 ? `${String(yes)} approved` : "", no > 0 ? `${String(no)} rejected` : "", asked > 0 ? `${String(asked)} with a question` : "",
    waiting > 0 ? `${String(waiting)} waiting` : ""].filter(Boolean).join(", ");
}

/** A job's client links (shared with the count on its Client links tab). */
export function useClientShortlists(jobId: string, enabled = true) {
  return useQuery({
    queryKey: clientShortlistsKey(jobId), enabled,
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/client-shortlists", { params: { path: { jobId } } })).items,
  });
}

export function ClientShortlists({ jobId, contactName, canEmail, start, onStarted }: {
  jobId: string; contactName?: string | null; canEmail: boolean;
  /** Candidates chosen on the pipeline for a new link. */
  start?: LinkCandidate[] | null; onStarted?: () => void;
}) {
  const links = useClientShortlists(jobId);
  const [making, setMaking] = useState<LinkCandidate[] | null>(null);
  // Those at the submitted kind: named as the job names it when it has one such stage ("Sent to client").
  const sentSteps = (useJobStages(jobId).data?.steps ?? []).filter((s) => s.stage === "submitted");
  const sent = sentSteps.length === 1 && sentSteps[0] ? sentSteps[0].label : "Submitted";
  const submitted = useMutation({
    mutationFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/applications", { params: { path: { jobId }, query: { stage: "submitted" } } })).items,
    onSuccess: (apps) => { setMaking(apps.map((a) => ({ applicationId: a.id, candidateId: a.candidateId, name: a.candidateName, stage: a.stage, step: a.step, category: a.category }))); },
  });
  const people = start ?? making;
  const close = () => { setMaking(null); submitted.reset(); onStarted?.(); };
  return (
    <section className="panel client-links" aria-label="Client links" id="client-links">
      <div className="row spread">
        <h3>Client links <span className="count-chip">{links.data?.length ?? 0}</span></h3>
        {!people && <button type="button" disabled={submitted.isPending} onClick={() => { submitted.mutate(); }}>New link for those at {sent}</button>}
      </div>
      <ErrorMessage error={links.error ?? submitted.error} />
      {people && <ClientLinkForm key={people.map((p) => p.applicationId).join()} jobId={jobId} people={people}
        contactName={contactName} canEmail={canEmail} onClose={close} />}
      {links.data?.length === 0 && !people && (
        <p className="muted small">
          No links yet. Send the client a link to the candidates you put forward: they read each CV and approve or reject them,
          and their answers move the candidates here. Choose candidates on the pipeline, or start from those at {sent}.
        </p>
      )}
      {links.data?.map((l) => <LinkCard key={l.id} link={l} jobId={jobId} />)}
    </section>
  );
}

function LinkCard({ link: l, jobId }: { link: Link; jobId: string }) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/client-shortlists/{shortlistId}/revoke", { params: { path: { shortlistId: l.id } } })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: clientShortlistsKey(jobId) }); },
  });
  return (
    <article className={`client-link-card ${l.status}`} aria-label={`Link of ${day(l.createdAt)}`}>
      <div className="row spread">
        <p className="client-link-meta">
          <span className={`badge link-${l.status}`}>{STATUS[l.status]}</span>{" "}
          <strong>{day(l.createdAt)}</strong>{l.createdByName ? ` by ${l.createdByName}` : ""}
          {l.emailedTo ? <span className="muted"> · emailed to {l.emailedTo}</span> : null}
          <span className="muted"> · {l.status === "open" ? `works until ${day(l.expiresAt)}` : l.revokedAt ? `revoked ${day(l.revokedAt)}` : `expired ${day(l.expiresAt)}`}</span>
        </p>
        {l.status === "open" && (
          <button type="button" className="danger-quiet" disabled={revoke.isPending}
            onClick={() => { if (window.confirm("Revoke this link? The client will no longer be able to open it.")) revoke.mutate(); }}>Revoke</button>
        )}
      </div>
      <p className="small">
        {l.openedAt ? <span className="opened">Opened {formatWhen(l.openedAt)}</span> : <span className="muted">Not opened yet</span>}
        {" · "}{answeredText(l)}
      </p>
      <ErrorMessage error={revoke.error} />
      <ul className="client-link-people">
        {l.candidates.map((c) => (
          <li key={c.id} className={c.decision ?? "waiting"}>
            <span className={`answer ${c.decision ?? "waiting"}`}>{c.decision ? ANSWER[c.decision] : "Waiting"}</span>
            <a href={`#/candidates/${c.candidateId}`}>{c.candidateName}</a>
            {c.label !== c.candidateName && <span className="muted small"> ({c.blind ? "blind: " : ""}shown as {c.label})</span>}
            {c.cvFileName ? <span className="muted small client-link-cv">{c.cvFileName}{c.cvCreatedAt && ` · ${formatWhen(c.cvCreatedAt)}`}</span>
              : <span className="warning small">CV deleted or replaced since{l.status === "open" ? ": the client cannot open it. Make a new link." : "."}</span>}
            {c.note && <span className="client-link-note-text small">Note: {c.note}</span>}
            {c.noteHidden && <span className="client-link-note-text small">Note hidden: it includes the salary.</span>}
            {c.comment && <span className="client-comment">“{c.comment}”</span>}
            {c.changedFrom && <span className="client-link-changed small">(changed their answer: was {WAS[c.changedFrom]})</span>}
          </li>
        ))}
      </ul>
    </article>
  );
}
