// Leads › Today (1.179.0), the morning lead inbox: the freshest open leads
// nobody has looked at yet, best first, each saying why now and who of your
// candidates fit it, ready to act on (To contact, or Not for us). With the
// follow-ups due (LeadFollowUps, 1.180.0), the
// morning search of JobStreet (LeadMorning), and Lead finder for one
// candidate below, folded (open when a candidate's page sent you here).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { formatDay } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { LeadFinder } from "./LeadFinder";
import { LeadFollowUps } from "./LeadFollowUps";
import { canFindLeads } from "./leadFinderLabels";
import { leadInboxKey, LeadMorning } from "./LeadMorning";
import { LeadPeopleList, useLeadPeople } from "./LeadPeople";
import { adLink, jobLeadsKey, siteOf } from "./LeadRow";
import "./lead-inbox.css";

type Item = Schemas["LeadInboxItem"];
type Status = Schemas["LeadStatus"];

const AGAIN_MS = 5000; // asked again while the morning search runs

/** One lead in the inbox: why now, its candidates, and what to do with it. */
function InboxCard({ item, rank, canManage, canSeePeople, people }: {
  item: Item; rank: number; canManage: boolean; canSeePeople: boolean; people: Schemas["LeadPeople"] | undefined;
}) {
  const queryClient = useQueryClient();
  const l = item.lead;
  const [showPeople, setShowPeople] = useState(false);
  const setStatus = useMutation({
    mutationFn: async (status: Status) =>
      unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: l.id } }, body: { version: l.version, status } })),
    onSettled: async () => { await queryClient.invalidateQueries({ queryKey: jobLeadsKey }); },
  });
  const link = adLink(l.url);
  const n = people?.people.length ?? item.people;
  const named = `${l.title} at ${l.companyName}`;
  const showsPeople = canSeePeople && n > 0;
  // The people line names them: its reason is not said twice.
  const why = showsPeople ? item.why.filter((w) => !/of your candidates fits?$/.test(w)) : item.why;
  return (
    <li className="inbox-card panel" aria-label={named}>
      <span className="inbox-rank" aria-hidden="true">{rank}</span>
      <div className="inbox-main">
        <div className="inbox-head">
          <a className="inbox-title" href={`#/leads?lead=${encodeURIComponent(l.id)}`}>{l.title}</a>
          <span className="inbox-company">
            {l.companyId ? <a href={`#/companies/${l.companyId}`}>{l.companyName}</a> : l.companyName}
          </span>
          {l.location && <span className="muted small">{l.location}</span>}
          {link && <a className="small" href={link} target="_blank" rel="noreferrer noopener">{siteOf(link)} ↗</a>}
        </div>
        <ul className="inbox-why" aria-label={`Why now: ${named}`}>
          {why.map((w) => <li key={w}>{w}</li>)}
        </ul>
        {showsPeople && (
          <button type="button" className="link small inbox-people" aria-expanded={showPeople} onClick={() => { setShowPeople(!showPeople); }}>
            <span aria-hidden="true">👥</span> {n === 1 ? "1 of your candidates fits" : `${String(n)} of your candidates fit`}
            {people && people.people.length > 0 && `: ${people.people.slice(0, 3).map((p) => p.name).join(", ")}${people.people.length > 3 ? "…" : ""}`}
          </button>
        )}
        {showPeople && <LeadPeopleList lead={l} canPitch={canManage} />}
        <ErrorMessage error={setStatus.error} />
      </div>
      {canManage && (
        <div className="inbox-acts">
          <button type="button" disabled={setStatus.isPending} onClick={() => { setStatus.mutate("to_contact"); }}
            aria-label={`To contact: ${named}`}>To contact</button>
          <button type="button" className="secondary" disabled={setStatus.isPending} onClick={() => { setStatus.mutate("ignored"); }}
            aria-label={`Not for us: ${named}`}>Not for us</button>
        </div>
      )}
    </li>
  );
}

/** candidateId: Lead finder's candidate from the address (opens it). */
export function LeadInbox({ permissions, candidateId }: { permissions: Permission[]; candidateId: string }) {
  const canManage = permissions.includes("leads:manage");
  const canSeePeople = permissions.includes("candidates:read");
  const finder = canFindLeads(permissions);
  const [finderOpen, setFinderOpen] = useState(candidateId !== "");
  const inbox = useQuery({
    queryKey: leadInboxKey,
    queryFn: async () => unwrap(await api.GET("/v1/job-leads/inbox")),
    refetchInterval: (q) => (q.state.data?.morning.state === "queued" || q.state.data?.morning.state === "running" ? AGAIN_MS : false),
  });
  const items = inbox.data?.items ?? [];
  const people = useLeadPeople(items.map((i) => i.lead.id), canSeePeople);
  const total = items.length + (inbox.data?.more ?? 0);
  const many = inbox.data?.atLeast ? `${String(total)}+` : String(total); // more fresh leads than are weighed

  return (
    <div className="lead-inbox">
      <ErrorMessage error={inbox.error} />
      {inbox.data && (
        <>
          <div className="inbox-top">
            <h3>{formatDay(inbox.data.day)}</h3>
            <p className="muted small">
              {total === 0 ? "No fresh leads." : `${many} fresh ${total === 1 ? "lead" : "leads"} nobody has looked at yet`}
              {inbox.data.more > 0 && `: the best ${String(items.length)} first`}
              {total > 0 && ". A lead leaves Today once it has a status, closes, or is over a week old."}
            </p>
          </div>
          <LeadFollowUps permissions={permissions} />
          <LeadMorning morning={inbox.data.morning} canManage={canManage} />
          {items.length > 0 ? (
            <ol className="inbox-list" aria-label="Today's leads">
              {items.map((item, i) => (
                <InboxCard key={item.lead.id} item={item} rank={i + 1} canManage={canManage} canSeePeople={canSeePeople} people={people.get(item.lead.id)} />
              ))}
            </ol>
          ) : (
            <p className="muted inbox-empty">Nothing new since last week. Leads come in from your sources, the clients you follow (Leads › Clients),
              the LinkedIn companion and the morning search.</p>
          )}
          {inbox.data.more > 0 && <p className="small"><a href="#/leads">All job leads</a></p>}
        </>
      )}
      {!inbox.data && inbox.isPending && <p className="muted">Loading today&apos;s leads…</p>}
      {finder && (
        <section className="inbox-finder" aria-label="Find leads for one candidate">
          <button type="button" className="link" aria-expanded={finderOpen} onClick={() => { setFinderOpen(!finderOpen); }}>
            {finderOpen ? "▾" : "▸"} Find leads for one candidate
          </button>
          {finderOpen && <LeadFinder key={candidateId} permissions={permissions} candidateId={candidateId} />}
        </section>
      )}
    </div>
  );
}
