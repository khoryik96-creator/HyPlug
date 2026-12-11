// Leads › Job leads (1.171.0): the candidates who fit each lead's ad, found
// in the background (by meaning, then by the ad's words), on its row
// ("3 people") and in its panel (who, and why).
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { Highlighted, tidySnippet } from "./possible/snippets";
import { WhyLine } from "./search/MeaningSearch";
import "./lead-people.css";

type People = Schemas["LeadPeople"];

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

/** In a lead's panel: the candidates who fit its ad, best first, and why. */
export function LeadPeopleList({ leadId }: { leadId: string }) {
  const people = useLeadPeople([leadId], true).get(leadId);
  return (
    <section className="lead-people" aria-label="Your candidates for this ad">
      <h4>Your candidates for this</h4>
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
