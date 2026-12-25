// Settings › JobAdder import's Make it live: sort the contacts, tick their
// buckets and make live what waits. Also after a Make live, while anything
// still waits: contacts whose bucket was not ticked then (1.254.0), and what
// was left out and has been put back since. What waits with a company or job
// left out stays with it, and is said so (1.258.0).
import { useState } from "react";

import type { Schemas } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { BUCKET, BUCKETS, type Bucket } from "./buckets";
import { countOf, ENTITIES, inWords, useWaitingCounts, useWaitingStaying } from "./waitingQuery";

/** Ticked at first. */
const FIRST: Bucket[] = ["keep", "check"];

type Counts = Schemas["JobadderWaitingCounts"];
const total = (c: Counts) => ENTITIES.reduce((n, e) => n + c[e], 0);
const NONE = { contacts: 0, jobs: 0, placements: 0, buckets: { keep: 0, check: 0, moved: 0, dead: 0, unsorted: 0 } };
const ASK = "Make what JobAdder brought live in HyPlug?";

export function MakeLive({ holding, busy, onStart }: {
  holding: boolean; busy: boolean; onStart: (run: Schemas["JobadderTransferRunIn"]) => void;
}) {
  const [ticked, setTicked] = useState(FIRST);
  const waiting = useWaitingCounts();
  const counts = waiting.data?.counts;
  const leftOut = waiting.data?.leftOut;
  const left = counts ? total(counts) : 0;
  const some = leftOut !== undefined && leftOut.companies + leftOut.jobs > 0;
  const stayRead = useWaitingStaying(some);
  const stay = (some && !stayRead.error && stayRead.data) || NONE; // those waiting that stay with a company or job left out
  const staying = stay.contacts + stay.jobs + stay.placements;
  const out = leftOut && total(leftOut) > 0 && (
    <>
      <p className="muted small">
        {inWords(leftOut)} {total(leftOut) === 1 ? "is left out and stays" : "are left out and stay"} in the archive.
        {staying > 0 && <> {inWords({ contacts: stay.contacts, jobs: stay.jobs, placements: stay.placements })} of those waiting {staying === 1 ? "stays" : "stay"} there too, as their company or job is left out.</>}
      </p>
      {some && <ErrorMessage error={stayRead.error} />}
    </>
  );
  if (!holding && !counts) return waiting.error ? <p className="muted">What is waiting could not be read.</p> : <p className="muted">Loading…</p>;
  if (!holding && left === 0) return <><p className="muted">Nothing is waiting: what was imported is live (people stay in the archive until brought in).</p>{out}</>;
  const goes = left - staying;
  const allStay = left > 0 && goes <= 0;
  const noneGoes = holding && left === 0 && leftOut !== undefined && total(leftOut) > 0; // everything was left out
  const noContacts = counts?.contacts === 0;
  const n = waiting.data?.buckets;
  const unsorted = n?.unsorted ?? 0; // the server refuses the buckets until all are sorted
  // Once the rest is live, a Make live of buckets no contact is in would do nothing.
  const nothing = !holding && counts !== undefined && n !== undefined && goes === counts.contacts - stay.contacts && ticked.every((b) => n[b] === stay.buckets[b]);
  // No bucket at all is every contact to the server, one put back or imported meanwhile too: with none waiting and none ticked, those ticked at first.
  const buckets = ticked.length > 0 ? ticked : FIRST;
  return (
    <>
      {holding
        ? <p>Companies, contacts, jobs and placements from JobAdder are waiting in the archive. People and notes stay in the archive until brought in.</p>
        : <p>{counts && inWords(counts)} from JobAdder {left === 1 ? "is" : "are"} still waiting after an earlier Make live.{!noContacts && !allStay && " Tick a bucket to make its contacts live too."}</p>}
      {out}
      {allStay || noneGoes ? (
        <p className="warning" role="status">
          {allStay ? "All that waits belongs to a company or job that is left out, so Make live would bring in nothing." : "Everything is left out, so Make live would bring in nothing."}
          {" "}Put back what you want under Left out in the Waiting list.
        </p>
      ) : (
        <>
          {!noContacts && (
            <>
              {holding && <p className="muted small">1. Sort the contacts, to see who is still worth having. 2. Make live the companies, jobs and placements, with the contacts you tick.</p>}
              <div className="row">
                <button type="button" disabled={busy} onClick={() => { onStart({ action: "score_contacts" }); }}>Sort contacts</button>
              </div>
              <fieldset className="jobadder-import-buckets">
                <legend>Contacts to make live</legend>
                {BUCKETS.map((b) => (
                  <label key={b}>
                    <input type="checkbox" checked={ticked.includes(b)}
                      onChange={(e) => { setTicked(e.target.checked ? [...ticked, b] : ticked.filter((x) => x !== b)); }} />
                    {" "}<b>{BUCKET[b].label}</b> {n && <span className="count-chip">{n[b]}</span>}
                    {stay.buckets[b] > 0 && <> <b className="small">{stay.buckets[b] === n?.[b] ? "all stay" : `${stay.buckets[b]} ${stay.buckets[b] === 1 ? "stays" : "stay"}`} with a company left out</b></>}
                    {" "}<span className="muted small">{BUCKET[b].hint}</span>
                  </label>
                ))}
              </fieldset>
              {unsorted > 0 && !busy && <p className="warning" role="status">{countOf(unsorted, "contacts")} {unsorted === 1 ? "is" : "are"} not sorted yet. Press Sort contacts first.</p>}
            </>
          )}
          <p className="muted small">This brings in everything that waits. To bring in only some, tick them in the Waiting list above and press Make live there.</p>
          <button type="button" className="primary" disabled={busy || (!noContacts && ticked.length === 0) || unsorted > 0 || nothing || (some && stayRead.isPending)}
            onClick={() => {
              if (window.confirm(holding ? `${ASK} From then on, what is new in each upload from MigratorX goes live by itself, without waiting first.` : ASK)) onStart({ action: "release", buckets });
            }}>
            Make everything live
          </button>
        </>
      )}
    </>
  );
}
