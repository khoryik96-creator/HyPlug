// Leads › Job leads: one lead in a panel beside the list (as Find HR is):
// where it came from, its status and follow-up date, notes, and the ad's text
// as saved (from its source, the companion, or pasted).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay, formatWhen, keysOf, LEAD_ORIGIN, LEAD_STATUS } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { handLead } from "./jdHandover";
import { adLink, FollowUp, jobLeadsKey, leadSite, LeadStar, localDay } from "./LeadRow";
import { LeadPeopleList, pitchedFor } from "./LeadPeople";
import { LeadReadAd } from "./LeadReadAd";
import { SaveError } from "./SaveError";
import { useUnderBars } from "./useUnderBars";

type Lead = Schemas["JobLead"];
export const jobLeadKey = (id: string) => ["job-leads", "one", id] as const;

/** Render it with key={lead.id}. `lead` is the newest copy known; the panel reads the lead (with its ad) again. */
export function LeadDetail({ lead: known, canManage, canSeePeople = false, canDelete = false, canCreateJob = false, pitch, onClose, onSaved, onFindHR, onFindJobs }: {
  lead: Lead; canManage: boolean; onClose: () => void; onSaved: (lead: Lead) => void; onFindHR: (() => void) | undefined;
  /** May make a job from it (1.188.0): those who add jobs and change leads. */
  canCreateJob?: boolean;
  /** May delete it (1.181.0): whoever saved it, or an owner or admin (leads.any:delete). */
  canDelete?: boolean;
  /** Shows your candidates who fit its ad (1.171.0): those who may read candidates. */
  canSeePeople?: boolean;
  /** The candidate whose pitch to the company opens at once (1.280.0: from Today). */
  pitch?: string | undefined;
  /** Find on LinkedIn, for this lead's company's jobs (1.159.0). */
  onFindJobs?: (() => void) | undefined;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: jobLeadKey(known.id),
    queryFn: async () => unwrap(await api.GET("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: known.id } } })),
  });
  const l = detail.data && detail.data.version >= known.version ? detail.data : known;
  const top = useUnderBars();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
    onClose();
  };
  const link = adLink(l.url);
  // Create job from this lead (1.188.0): Add job on Jobs, filled in from it (its ad's text too) for checking, with whom they were pitched for it.
  const createJob = () => {
    const pitched = pitchedFor(queryClient, l.id);
    handLead({ leadId: l.id, title: l.title, companyId: l.companyId, companyName: l.companyName, location: l.location, adText: detail.data?.ad?.text ?? null,
      ...(pitched.length > 0 ? { people: pitched } : {}) });
    window.location.hash = "#/jobs";
  };
  return (
    <aside className="panel lead-hr lead-detail" aria-label={`Lead: ${l.title} at ${l.companyName}`} onKeyDown={onKeyDown}
      style={top === null ? undefined : { "--lead-hr-top": `${String(top + 12)}px` } as CSSProperties}>
      <div className="lead-hr-head">
        <h3 ref={head} tabIndex={-1}>{l.title}</h3>
        <button type="button" className="icon-action" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      <p className="lead-hr-company">
        {l.companyId ? <a href={`#/companies/${l.companyId}`}>{l.companyName}</a> : <strong>{l.companyName}</strong>}
        {l.location && <span className="muted"> · {l.location}</span>}
      </p>
      <div className="row lead-detail-actions">
        <LeadStar lead={l} />
        {link && <a className="doc-btn" href={link} target="_blank" rel="noreferrer noopener">Open the ad ↗</a>}
        {canCreateJob && !l.job && <button type="button" className="doc-btn primary" disabled={detail.isPending} onClick={createJob}>Create job from this lead</button>}
        {onFindHR && <button type="button" className="doc-btn" onClick={onFindHR}>Find HR</button>}
        {onFindJobs && <button type="button" className="doc-btn" onClick={onFindJobs}>Jobs at this company on LinkedIn</button>}
        {canDelete && <LeadDelete lead={l} onDeleted={onClose} />}
      </div>
      <dl className="lead-detail-facts small">
        {l.job && <><dt>Job</dt><dd><a href={`#/jobs/${l.job.id}`}>{l.job.title}</a></dd></>}
        <dt>Came in</dt><dd>{LEAD_ORIGIN[l.origin]}</dd>
        {l.portal && <><dt>Site</dt><dd>{leadSite(l)}</dd></>}
        <dt>Posted</dt><dd>{l.postedAt ? formatDay(localDay(l.postedAt)) : <span className="muted">Not given</span>}</dd>
        <dt>First seen</dt><dd>{formatDay(localDay(l.firstSeenAt))}</dd>
        {l.closedAt && <><dt>Closed</dt><dd>{formatDay(localDay(l.closedAt))} (no longer listed)</dd></>}
        {l.foundFor.length > 0 && <><dt>Found for</dt><dd>{l.foundFor.map((f, i) => <span key={f.candidateId}>{i > 0 && ", "}<a href={`#/candidates/${f.candidateId}`}>{f.name}</a></span>)}</dd></>}
      </dl>
      {canSeePeople && <LeadPeopleList lead={l} canPitch={canManage} {...(pitch ? { pitch } : {})} onFindHR={onFindHR} />}
      {canManage ? <LeadFollowUpForm key={l.version} lead={l} onSaved={onSaved} /> : (
        <div><strong>{LEAD_STATUS[l.status]}</strong><FollowUp lead={l} />{l.notes && <p className="lead-detail-notes">{l.notes}</p>}</div>
      )}
      <ErrorMessage error={detail.error} />
      <LeadAd ad={detail.data?.ad} loading={detail.isPending} hasLink={link !== null} />
      {canManage && detail.data && !detail.data.ad && <LeadReadAd lead={l} onRead={async () => { await queryClient.invalidateQueries({ queryKey: jobLeadKey(l.id) }); }} />}
    </aside>
  );
}

/** Delete the lead for good (1.181.0), asked first. */
function LeadDelete({ lead: l, onDeleted }: { lead: Lead; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => unwrap(await api.DELETE("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: l.id } } })),
    onSuccess: async (done) => {
      // Its copies on other sites the caller may not delete stay (1.182.1): said, as one shows in its place.
      // Another person saved them, or a source brought them in (1.182.2): only an owner or admin deletes those.
      if (done.kept > 0) window.alert(`Deleted. ${done.kept === 1 ? "A copy of this job on another site stays" : `${String(done.kept)} copies of this job on other sites stay`}: you did not save ${done.kept === 1 ? "it" : "them"}, so only an owner or admin can delete ${done.kept === 1 ? "it" : "them"}.`);
      onDeleted();
      await Promise.all([queryClient.invalidateQueries({ queryKey: jobLeadsKey }), queryClient.invalidateQueries({ queryKey: ["folders"] })]);
    },
  });
  return (
    <>
      <button type="button" className="doc-btn danger" disabled={remove.isPending} aria-label={`Delete lead: ${l.title} at ${l.companyName}`}
        onClick={() => { if (window.confirm(`Delete the lead "${l.title}" at ${l.companyName}? It goes for good, with its notes and the ad's text.`)) remove.mutate(); }}>
        Delete
      </button>
      <ErrorMessage error={remove.error} />
    </>
  );
}

/** Status, follow-up date and notes, saved together. */
function LeadFollowUpForm({ lead: l, onSaved }: { lead: Lead; onSaved: (lead: Lead) => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ status: l.status, followUpOn: l.followUpOn ?? "", notes: l.notes ?? "" });
  const changed = form.status !== l.status || form.followUpOn !== (l.followUpOn ?? "") || form.notes.trim() !== (l.notes ?? "");
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", {
      params: { path: { jobLeadId: l.id } },
      body: {
        version: l.version,
        ...(form.status !== l.status ? { status: form.status } : {}),
        ...(form.followUpOn !== (l.followUpOn ?? "") ? { followUpOn: form.followUpOn || null } : {}),
        ...(form.notes.trim() !== (l.notes ?? "") ? { notes: form.notes.trim() || null } : {}),
      },
    })),
    onSuccess: (saved) => { queryClient.setQueryData(jobLeadKey(l.id), (old: Lead | undefined) => ({ ...saved, ad: old?.ad ?? null })); onSaved(saved); },
    onSettled: async () => { await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); },
  });
  return (
    <form className="lead-detail-form" aria-label="Follow-up" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="row">
        <label className="field">Status
          <select value={form.status} onChange={(e) => { setForm({ ...form, status: e.target.value as Schemas["LeadStatus"] }); }}>
            {keysOf(LEAD_STATUS).map((s) => <option key={s} value={s}>{LEAD_STATUS[s]}</option>)}
          </select>
        </label>
        <label className="field">Follow up on
          <input type="date" value={form.followUpOn} onChange={(e) => { setForm({ ...form, followUpOn: e.target.value }); }} />
        </label>
      </div>
      <label className="field">Notes
        <textarea rows={2} maxLength={2000} value={form.notes} placeholder="Who you spoke to, what was said"
          onChange={(e) => { setForm({ ...form, notes: e.target.value }); }} />
      </label>
      <SaveError error={save.error} shown={[]} onReload={() => { void queryClient.invalidateQueries({ queryKey: jobLeadsKey }); }} />
      {changed && <div className="row"><button type="submit" className="primary" disabled={save.isPending}>Save</button></div>}
    </form>
  );
}

const SHORT = 700;

function LeadAd({ ad, loading, hasLink }: { ad: Schemas["JobLeadAd"] | null | undefined; loading: boolean; hasLink: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <section className="lead-ad" aria-label="The ad">
      <h4>The ad</h4>
      {ad ? (
        <>
          <div className="lead-ad-text">{all || ad.text.length <= SHORT ? ad.text : `${ad.text.slice(0, SHORT).trimEnd()}…`}</div>
          {ad.text.length > SHORT && <button type="button" className="link" onClick={() => { setAll(!all); }}>{all ? "Show less" : "Show all of it"}</button>}
          <p className="muted small">Saved {formatWhen(ad.savedAt)}.{ad.truncated && " The ad was longer: only its first 16,000 characters are kept."}</p>
        </>
      ) : loading ? <p className="muted small">Loading…</p> : (
        <p className="muted small">No text saved for this ad.{hasLink && " Open the ad to read it."}</p>
      )}
    </section>
  );
}
