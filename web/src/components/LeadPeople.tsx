// Leads › Job leads (1.171.0): the candidates who fit each lead's ad, found
// in the background (by meaning, then by the ad's words), on its row
// ("3 people") and in its panel (who, and why). Each can be pitched to the
// ad's company (1.281.0: LeadPitch), or says why not.
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { dropHashParam } from "../hashQuery";
import { formatDay } from "../labels";
import { LeadPitch } from "./LeadPitch";
import { localDay } from "./LeadRow";
import { Highlighted, tidySnippet } from "./possible/snippets";
import { WhyLine } from "./search/MeaningSearch";
import "./lead-people.css";

type People = Schemas["LeadPeople"];
type Pitch = Schemas["LeadPitch"];

/** Under the leads' key, so whatever refreshes the leads refreshes their people. */
export const leadPeopleKey = (ids: string[]) => ["job-leads", "people", ids] as const;

const ASK_MAX = 100; // leads per request
const AGAIN_MS = 4000; // asked again while some are being found...
const AGAIN_TIMES = 45; // ...for about three minutes at most

/** The candidates who fit each of these leads, by lead id (on: whether to ask; the user may read candidates). */
export function useLeadPeople(ids: string[], on: boolean): Map<string, People> {
  const polls = useRef(0); // asked again since nothing was being found (a later finding starts again)
  const query = useQuery({
    queryKey: leadPeopleKey(ids),
    enabled: on && ids.length > 0,
    queryFn: async () => {
      const out: People[] = [];
      for (let i = 0; i < ids.length; i += ASK_MAX) {
        const got = unwrap(await api.POST("/v1/job-leads/people", { body: { leadIds: ids.slice(i, i + ASK_MAX) } }));
        out.push(...got.items);
      }
      return out;
    },
    refetchInterval: (q) => {
      if (!q.state.data?.some((p) => p.finding)) {
        polls.current = 0;
        return false;
      }
      polls.current += 1;
      return polls.current <= AGAIN_TIMES ? AGAIN_MS : false;
    },
  });
  return useMemo(() => new Map((query.data ?? []).map((p) => [p.leadId, p])), [query.data]);
}

const count = (n: number) => `${String(n)} ${n === 1 ? "person" : "people"}`;

/** On a lead's row: how many of your candidates fit it, opening the lead's panel to see who. */
export function LeadPeopleTag({ people, title, onOpen }: { people: People | undefined; title: string; onOpen: () => void }) {
  const n = people?.people.length ?? 0;
  if (n === 0) return null;
  const names = people?.people.map((p) => p.name).join(", ") ?? "";
  return (
    <button type="button" className="lead-people-tag" onClick={onOpen} aria-label={`${count(n)} for ${title}: ${names}`}
      title={`Your candidates who fit this ad: ${names}`}>
      <span aria-hidden="true">👥</span> {count(n)} for this
    </button>
  );
}

/** Why someone is not to be pitched to the ad's company, or that they were. */
const OFF: Record<Exclude<Pitch["state"], "ok" | "pitched">, string> = {
  works_there: "Works there", on_their_job: "Was on a job of theirs", placed: "Placed", not_looking: "Not looking",
};

/** "Pitched 27 Dec by Bea Lim for Accountant" (another ad of the company's). */
export function pitchedLine(p: Pitch): string {
  return ["Pitched", p.at ? formatDay(localDay(p.at)) : "", p.byName ? `by ${p.byName}` : "", p.forTitle ? `for ${p.forTitle}` : ""].filter(Boolean).join(" ");
}

/** Said over the email to a company they were pitched to already ("": they were not): Bola's cards and old links open it again. */
function pitchedBefore(p: Pitch | undefined, company: string): string {
  if (p?.state !== "pitched") return "";
  return `Already pitched to ${company}${p.at ? ` on ${formatDay(localDay(p.at))}` : ""}${p.byName ? ` by ${p.byName}` : ""}${p.forTitle ? `, for ${p.forTitle}` : ""}. Send this only if you mean to write again.`;
}

/** Whom the lead's company was pitched for this ad (not for another of its), of those its panel shows. */
export function pitchedFor(client: QueryClient, leadId: string): { id: string; name: string }[] {
  const shown = client.getQueryData<People[]>(leadPeopleKey([leadId]))?.find((p) => p.leadId === leadId);
  return (shown?.people ?? []).filter((p) => p.pitch?.state === "pitched" && !p.pitch.forTitle).map((p) => ({ id: p.candidateId, name: p.name }));
}

/** In a lead's panel: the candidates who fit its ad, best first, and why; with canPitch, each to pitch to its company. */
export function LeadPeopleList({ lead, canPitch = false, pitch = "", onFindHR }: {
  lead: { id: string; title: string; companyName: string }; canPitch?: boolean;
  /** The candidate whose pitch opens at once (from Today). */
  pitch?: string; onFindHR?: (() => void) | undefined;
}) {
  const people = useLeadPeople([lead.id], true).get(lead.id);
  const [pitching, setPitching] = useState(canPitch ? pitch : "");
  const before = pitchedBefore(people?.people.find((p) => p.candidateId === pitching)?.pitch, lead.companyName);
  const open = people?.openJob;
  return (
    <section className="lead-people" aria-label="Your candidates for this ad">
      <h4>Your candidates for this</h4>
      {open && <p className="small lead-people-job">{lead.companyName} has this job open with you: put them on <a href={`#/jobs/${open.id}`}>{open.title}</a>.</p>}
      {pitching && <LeadPitch lead={lead} candidateId={pitching} before={before} onFindHR={onFindHR}
        onClose={() => { setPitching(""); dropHashParam("pitch"); }} />}
      {!people ? <p className="muted small">Loading…</p>
        : people.people.length === 0 ? (
          <p className="muted small">{people.finding ? "Looking through your candidates…" : "None of your candidates fit this ad yet."}</p>
        ) : (
          <>
            <ol className="lead-people-list">
              {people.people.map((p) => (
                <li key={p.candidateId}>
                  <a href={`#/candidates/${p.candidateId}`}><strong>{p.name}</strong></a>
                  {p.currentTitle && <span className="muted"> · {p.currentTitle}</span>}
                  {p.pitch && p.pitch.state !== "ok" && <span className={p.pitch.state === "pitched" ? "lead-people-pitch done" : "lead-people-pitch"}>
                    {p.pitch.state === "pitched" ? pitchedLine(p.pitch) : OFF[p.pitch.state]}</span>}
                  {canPitch && !open && p.pitch?.state === "ok" && <button type="button" className="doc-btn lead-people-write" aria-label={`Pitch ${p.name} to ${lead.companyName}`}
                    title={`Write to ${lead.companyName} about them`} onClick={() => { setPitching(p.candidateId); }}>Pitch</button>}
                  <div className="small">
                    {p.why ? <WhyLine why={p.why} showWords={false} />
                      : p.snippet ? <span className="muted">CV says: <Highlighted text={tidySnippet(p.snippet)} /></span>
                        : <span className="muted">Their CV has the ad’s words</span>}
                  </div>
                </li>
              ))}
            </ol>
            {people.finding && <p className="muted small">Still looking: more may come.</p>}
          </>
        )}
    </section>
  );
}
