// Settings › JobAdder import's Make it live: sort the contacts, tick their
// buckets and make live what waits. Also after a Make live, while anything
// still waits: contacts whose bucket was not ticked then (1.254.0), and what
// was left out and has been put back since.
import { useState } from "react";

import type { Schemas } from "../../api/client";
import { BUCKET, BUCKETS, type Bucket } from "./buckets";
import { countOf, ENTITIES, inWords, useWaitingCounts } from "./waitingQuery";

/** Ticked at first. */
const FIRST: Bucket[] = ["keep", "check"];

type Counts = Schemas["JobadderWaitingCounts"];
const total = (c: Counts) => ENTITIES.reduce((n, e) => n + c[e], 0);

export function MakeLive({ holding, busy, onStart }: {
  holding: boolean; busy: boolean; onStart: (run: Schemas["JobadderTransferRunIn"]) => void;
}) {
  const [ticked, setTicked] = useState(FIRST);
  const waiting = useWaitingCounts();
  const counts = waiting.data?.counts;
  const left = counts ? total(counts) : 0;
  const out = waiting.data && total(waiting.data.leftOut) > 0 && (
    <p className="muted small">{inWords(waiting.data.leftOut)} {total(waiting.data.leftOut) === 1 ? "is left out and stays" : "are left out and stay"} in the archive.</p>
  );
  if (!holding && left === 0) {
    return waiting.isPending ? <p className="muted">Loading…</p>
      : <><p className="muted">Nothing is waiting: what was imported is live (people stay in the archive until brought in).</p>{out}</>;
  }
  const noContacts = counts?.contacts === 0;
  const n = waiting.data?.buckets;
  const unsorted = n?.unsorted ?? 0; // the server refuses the buckets until all are sorted
  // Once the rest is live, a Make live of buckets no contact is in would do nothing.
  const nothing = !holding && counts !== undefined && n !== undefined && left === counts.contacts && ticked.every((b) => n[b] === 0);
  // No bucket at all is every contact to the server, one put back or imported meanwhile too: with none waiting and none ticked, those ticked at first.
  const buckets = ticked.length > 0 ? ticked : FIRST;
  return (
    <>
      {holding
        ? <p>Companies, contacts, jobs and placements from JobAdder are waiting in the archive. People and notes stay in the archive until brought in.</p>
        : <p>{counts && inWords(counts)} from JobAdder {left === 1 ? "is" : "are"} still waiting after an earlier Make live.{!noContacts && " Tick a bucket to make its contacts live too."}</p>}
      {out}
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
                {" "}<b>{BUCKET[b].label}</b> {n && <span className="count-chip">{n[b]}</span>} <span className="muted small">{BUCKET[b].hint}</span>
              </label>
            ))}
          </fieldset>
          {unsorted > 0 && !busy && <p className="warning" role="status">{countOf(unsorted, "contacts")} {unsorted === 1 ? "is" : "are"} not sorted yet. Press Sort contacts first.</p>}
        </>
      )}
      <button type="button" className="primary" disabled={busy || (!noContacts && ticked.length === 0) || unsorted > 0 || nothing}
        onClick={() => { if (window.confirm("Make what JobAdder brought live in HyPlug?")) onStart({ action: "release", buckets }); }}>
        Make live
      </button>
    </>
  );
}
