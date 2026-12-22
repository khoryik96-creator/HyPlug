// Settings › JobAdder import's Make it live: sort the contacts, tick their
// buckets and make live what waits. Also after a Make live, while contacts
// it left in the archive wait (1.254.0): their bucket can be ticked now.
import { useState } from "react";

import type { Schemas } from "../../api/client";
import { BUCKET, BUCKETS, type Bucket } from "./buckets";
import { useWaitingCounts } from "./waitingQuery";

export function MakeLive({ holding, busy, onStart }: {
  holding: boolean; busy: boolean; onStart: (run: Schemas["JobadderTransferRunIn"]) => void;
}) {
  const [ticked, setTicked] = useState<Bucket[]>(["keep", "check"]);
  const waiting = useWaitingCounts();
  const left = waiting.data?.counts.contacts ?? 0;
  if (!holding && left === 0) {
    return waiting.isPending ? <p className="muted">Loading…</p>
      : <p className="muted">Nothing is waiting: what was imported is live (people stay in the archive until brought in).</p>;
  }
  const n = waiting.data?.buckets;
  // Once the rest is live, a Make live of buckets no contact is in would do nothing (one not sorted goes live with any).
  const nothing = !holding && n !== undefined && n.unsorted === 0 && ticked.every((b) => n[b] === 0);
  return (
    <>
      {holding
        ? <p>Companies, contacts, jobs and placements from JobAdder are waiting in the archive. People and notes stay in the archive until brought in.</p>
        : <p>{left === 1 ? "1 contact" : `${left} contacts`} from JobAdder stayed in the archive at an earlier Make live: their bucket was not ticked. Tick one to make its contacts live too.</p>}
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
      <button type="button" className="primary" disabled={busy || ticked.length === 0 || nothing}
        onClick={() => { if (window.confirm("Make what JobAdder brought live in HyPlug?")) onStart({ action: "release", buckets: ticked }); }}>
        Make live
      </button>
    </>
  );
}
