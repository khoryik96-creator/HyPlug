// Leads › Job leads: one lead's row, and the bits its side panel shares (the
// favourite star, the follow-up date, where it came from).
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay, keysOf, LEAD_ORIGIN, LEAD_PORTAL, LEAD_STATUS } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import "./favouriteStars.css";

type Lead = Schemas["JobLead"];
export const jobLeadsKey = ["job-leads"] as const;
export const findHrButtonId = (leadId: string) => `find-hr-${leadId}`;
export const leadButtonId = (leadId: string) => `lead-${leadId}`;

/** A web address that may be a link (never javascript: and the like). */
export const adLink = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

const ymd = (d: Date) => `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Today, YYYY-MM-DD, where the viewer is. */
export function today(): string {
  return ymd(new Date());
}

/** The day a moment (an ISO date-time) falls on where the viewer is, YYYY-MM-DD (not the UTC day). */
export function localDay(at: string): string {
  return ymd(new Date(at));
}

/** When the ad was posted; without a posted date, when HyPlug first saw it (and says so). */
export function PostedDay({ lead: l }: { lead: Lead }) {
  if (l.postedAt) return <>{formatDay(localDay(l.postedAt))}</>;
  return <span className="muted" title="The ad gives no posted date: this is when HyPlug first saw it">seen {formatDay(localDay(l.firstSeenAt))}</span>;
}

/** The site a lead's ad is on ("JobStreet"; another site by its name, "careers.maju.com.my"), "" without an address. */
export function leadSite(l: Lead): string {
  if (!l.portal) return "";
  if (l.portal !== "other") return LEAD_PORTAL[l.portal];
  try { return new URL(l.url ?? "").hostname.replace(/^www\./, ""); } catch { return LEAD_PORTAL.other; }
}

/** The follow-up date, due (today or past) in red. */
export function FollowUp({ lead: l }: { lead: Lead }) {
  if (!l.followUpOn || l.status === "client" || l.status === "ignored") return null;
  const due = l.followUpOn <= today();
  return <div className={due ? "lead-follow-up due small" : "lead-follow-up muted small"}>{due ? "Follow up due " : "Follow up "}{formatDay(l.followUpOn)}</div>;
}

/** The caller's own star on a lead. */
export function LeadStar({ lead: l }: { lead: Lead }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: async () => {
      const opts = { params: { path: { jobLeadId: l.id } } };
      unwrap(l.favorite ? await api.DELETE("/v1/job-leads/{jobLeadId}/favorite", opts) : await api.PUT("/v1/job-leads/{jobLeadId}/favorite", opts));
    },
    onSettled: async () => { await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); },
  });
  const on = l.favorite;
  return (
    <>
      <button type="button" className={`fav-star${on ? " on" : ""}`} aria-pressed={on} disabled={toggle.isPending}
        aria-label={on ? `Take ${l.title} at ${l.companyName} out of your favourites` : `Add ${l.title} at ${l.companyName} to your favourites`}
        title={on ? "Your favourite: click to take it out" : "Add to your favourites"} onClick={() => { toggle.mutate(); }}>{on ? "★" : "☆"}</button>
      <ErrorMessage error={toggle.error} />
    </>
  );
}

/** A lead's status as a dropdown (for those who may change leads). */
export function LeadStatusSelect({ lead: l, onSaved }: { lead: Lead; onSaved: (saved: Lead) => void }) {
  const queryClient = useQueryClient();
  const setStatus = useMutation({
    mutationFn: async (status: Schemas["LeadStatus"]) =>
      unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: l.id } }, body: { version: l.version, status } })),
    onSuccess: onSaved,
    onSettled: async () => { await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); },
  });
  return (
    <>
      <select aria-label={`Status of ${l.title} at ${l.companyName}`} value={l.status} disabled={setStatus.isPending}
        onChange={(e) => { setStatus.mutate(e.target.value as Schemas["LeadStatus"]); }}>
        {keysOf(LEAD_STATUS).map((s) => <option key={s} value={s}>{LEAD_STATUS[s]}</option>)}
      </select>
      <ErrorMessage error={setStatus.error} />
    </>
  );
}

/** The candidates a lead was saved for from Lead finder (those the viewer may see), as links. */
export function FoundFor({ lead: l }: { lead: Lead }) {
  if (l.foundFor.length === 0) return null;
  return (
    <div className="lead-found-for small">
      <span className="muted">Found for</span>
      {l.foundFor.map((f) => <a key={f.candidateId} className="chip" href={`#/candidates/${f.candidateId}`}>{f.name}</a>)}
    </div>
  );
}

export type PanelMode = "detail" | "hr";

/** open: what this lead's side panel shows, if it is open. */
export function LeadRow({ lead: l, canManage, open, onSaved, onOpen, onFindHR }: {
  lead: Lead; canManage: boolean; open: PanelMode | null; onSaved: (saved: Lead) => void; onOpen: () => void; onFindHR: (() => void) | undefined;
}) {
  const link = adLink(l.url);
  return (
    <tr className={open ? "lead-open" : undefined}>
      <td className="lead-star"><LeadStar lead={l} /></td>
      <td className="lead-c-company">{l.companyId ? <a href={`#/companies/${l.companyId}`}>{l.companyName}</a> : <><strong>{l.companyName}</strong><div className="muted small">not in HyPlug yet</div></>}</td>
      <td className="lead-c-job">
        <div className="lead-title-line">
          <button type="button" id={leadButtonId(l.id)} className="link lead-title" aria-pressed={open === "detail"} onClick={onOpen}>{l.title}</button>
          {link && <a className="lead-ad-link" href={link} target="_blank" rel="noreferrer noopener" aria-label={`Open the ad: ${l.title}`} title="Open the ad">↗</a>}
        </div>
        {l.notes && <div className="muted small lead-notes">{l.notes}</div>}
        <FoundFor lead={l} />
      </td>
      <td className="lead-c-where">{l.location}</td>
      <td className="lead-c-from small">{leadSite(l)}<div className="muted">{LEAD_ORIGIN[l.origin]}</div></td>
      <td className="lead-c-posted"><PostedDay lead={l} />{l.closedAt && <span className="muted"> · closed</span>}</td>
      <td className="lead-c-status">
        {canManage ? <LeadStatusSelect lead={l} onSaved={onSaved} /> : LEAD_STATUS[l.status]}
        <FollowUp lead={l} />
      </td>
      {onFindHR && <td className="lead-find-hr">
        <button type="button" id={findHrButtonId(l.id)} className="doc-btn" aria-pressed={open === "hr"} aria-label={`Find HR for ${l.companyName}`} onClick={onFindHR}>Find HR</button>
      </td>}
    </tr>
  );
}
