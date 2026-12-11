// Leads › Job leads: one lead's row, and the bits its side panel shares (the
// favourite star, the follow-up date, where it came from).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type React from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay, keysOf, LEAD_PORTAL, LEAD_STATUS } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { LeadPeopleTag } from "./LeadPeople";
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

/** Where a company is on LinkedIn: its page in HyPlug, or else a LinkedIn search for its name; null without either. */
export function companyOnLinkedin(name: string, page: string | null): string | null {
  if (page && /^https?:\/\//i.test(page)) return page;
  const words = name.trim();
  return words ? `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(words)}` : null;
}

/**
 * A lead's company cell (1.161.0): its name (a link when in HyPlug), a link to
 * it on LinkedIn, and for one not in HyPlug, Add to HyPlug (which offers the
 * companies with a similar name first, then adds it).
 */
export function LeadCompanyCell({ name, companyId, page, onAdd }: {
  name: string; companyId: string | null; page: string | null; onAdd?: () => void;
}) {
  const linkedin = companyOnLinkedin(name, page);
  return (
    <td className="lead-c-company">
      <div className="lead-company-line">
        {companyId ? <a href={`#/companies/${companyId}`}>{name}</a> : <strong>{name || <span className="muted">Company not named</span>}</strong>}
        {linkedin && <a className="lead-linkedin" href={linkedin} target="_blank" rel="noreferrer noopener"
          aria-label={page ? `${name} on LinkedIn` : `Find ${name} on LinkedIn`} title={page ? "Its LinkedIn page" : "Find it on LinkedIn"}>
          <span className="linkedin-mark" aria-hidden="true">in</span></a>}
      </div>
      {!companyId && <div className="muted small">not in HyPlug yet{onAdd && <> · <button type="button" className="link small lead-add-company"
        aria-label={`Add ${name} to HyPlug`} onClick={onAdd}>Add to HyPlug</button></>}</div>}
    </td>
  );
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

export type PanelMode = "detail" | "hr";

/** open: what this lead's side panel shows, if it is open. */
export function LeadRow({ lead: l, canManage, open, onSaved, onOpen, onFindHR, onAddCompany, pick, drag, people }: {
  lead: Lead; canManage: boolean; open: PanelMode | null; onSaved: (saved: Lead) => void; onOpen: () => void; onFindHR: (() => void) | undefined;
  /** Your candidates who fit its ad (1.171.0); undefined: not asked or not known yet. */
  people?: Schemas["LeadPeople"];
  /** Opens (never closes) the Find HR panel at its company step. */
  onAddCompany?: () => void;
  /** The row chosen with a click, for folders (useRowPicking's rowProps), and dragged onto a folder (1.167.0). */
  pick?: { className?: string } & React.HTMLAttributes<HTMLTableRowElement>;
  drag?: React.HTMLAttributes<HTMLElement>;
}) {
  const link = adLink(l.url);
  const { className: picked, ...picking } = pick ?? {};
  return (
    <tr {...picking} className={[open ? "lead-open" : "", picked ?? ""].join(" ").trim() || undefined}>
      <td className="lead-star"><LeadStar lead={l} /></td>
      <LeadCompanyCell name={l.companyName} companyId={l.companyId} page={l.companyLinkedinUrl} onAdd={onAddCompany} />
      <td className="lead-c-job" {...drag}>
        <div className="lead-title-line">
          <button type="button" id={leadButtonId(l.id)} className="link lead-title" aria-pressed={open === "detail"} onClick={onOpen}>{l.title}</button>
          {link && <a className="lead-ad-link" href={link} target="_blank" rel="noreferrer noopener" aria-label={`Open the ad: ${l.title}`} title="Open the ad">↗</a>}
          {leadSite(l) && <span className="lead-site-tag">{leadSite(l)}</span>}
        </div>
        <LeadSignals lead={l} people={people} onPeople={() => { if (open !== "detail") onOpen(); }} />
        {l.notes && <div className="muted small lead-notes">{l.notes}</div>}
      </td>
      <td className="lead-c-where">{l.location}</td>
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

/** The site an address is on, by name ("JobStreet"; another by its host). */
export function siteOf(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (/(^|\.)linkedin\.com$/.test(host)) return "LinkedIn";
    if (/(^|\.)(jobstreet|jobsdb|seek)\./.test(host)) return /jobsdb/.test(host) ? "JobsDB" : /seek/.test(host) ? "SEEK" : "JobStreet";
    return host;
  } catch { return "another site"; }
}

/**
 * Why a lead is worth a call now (1.170.0): its company is your client, has
 * several roles open, the ad has been open a month or more, or the job was
 * posted again after its earlier ad closed. And the same job's ads on other
 * sites ("Also on JobStreet"), listed with it. First, how many of your
 * candidates fit it (1.171.0), opening the lead to see who.
 */
export function LeadSignals({ lead: l, people, onPeople }: { lead: Lead; people?: Schemas["LeadPeople"]; onPeople?: () => void }) {
  const s = l.signals;
  const copies = (l.alsoAt ?? []).filter((c) => adLink(c.url));
  const open = s?.openDays ?? null;
  const said = [
    s?.client && { key: "client", text: "Your client", tip: "Its company is one of your clients" },
    s && s.roles >= 2 && { key: "roles", text: `Hiring ${String(s.roles)} roles`, tip: "Jobs this company has open now, one per job however many sites post it" },
    open !== null && open >= 30 && { key: "open", text: `Open ${String(open)} days`, tip: "Still listed a month or more after it was posted: hard to fill" },
    s?.reposted && { key: "reposted", text: "Posted again", tip: "An earlier ad for this job closed, and it was posted again: hard to fill" },
  ].filter((x): x is { key: string; text: string; tip: string } => !!x);
  const hasPeople = !!onPeople && (people?.people.length ?? 0) > 0;
  if (said.length === 0 && copies.length === 0 && !hasPeople) return null;
  return (
    <div className="lead-signals small">
      {hasPeople && <LeadPeopleTag people={people} title={l.title} onOpen={onPeople} />}
      {said.map((x) => <span key={x.key} className={`lead-signal ${x.key}`} title={x.tip}>{x.text}</span>)}
      {copies.map((c) => (
        <a key={c.leadId} className="lead-also" href={c.url} target="_blank" rel="noreferrer noopener" title="The same job's ad on another site">Also on {siteOf(c.url)} ↗</a>
      ))}
    </div>
  );
}
