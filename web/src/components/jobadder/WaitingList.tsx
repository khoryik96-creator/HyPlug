// Settings › JobAdder import's Waiting list (1.254.0): the companies,
// contacts, jobs and placements waiting in the archive until Make live, a
// tab each with its count. Read-only: it helps decide which contacts'
// buckets to tick. Shown whenever anything is waiting: also after a Make
// live, for the contacts it left in the archive.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "../ErrorMessage";
import { SectionTabs } from "../SectionTabs";
import { type Entity, ENTITY_LABEL, useWaitingCounts, waitingKey } from "./waitingQuery";
import { WaitingKind } from "./WaitingKind";
import "./waiting.css";

const ENTITIES = Object.keys(ENTITY_LABEL) as Entity[];

/** holding: an import is held until Make live (else only contacts an earlier one left can wait). */
export function WaitingList({ running, holding }: { running: boolean; holding: boolean }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Entity>("contacts");
  const first = useWaitingCounts();
  const wasRunning = useRef(running);
  useEffect(() => { // a run finished: what waits may have changed
    if (wasRunning.current && !running) void client.invalidateQueries({ queryKey: waitingKey });
    wasRunning.current = running;
  }, [running, client]);
  if (first.error) return <section className="panel" aria-label="Waiting list"><h3>Waiting list</h3><ErrorMessage error={first.error} /></section>;
  if (first.isPending && holding) return <section className="panel" aria-label="Waiting list" aria-busy="true"><h3>Waiting list</h3><p className="muted">Loading…</p></section>;
  const counts = first.data?.counts;
  if (!counts || ENTITIES.every((e) => counts[e] === 0)) return null;
  return (
    <section className="panel jobadder-waiting" aria-label="Waiting list">
      <h3>Waiting list</h3>
      <p className="muted small">
        {holding
          ? "What Make live would bring into HyPlug, as JobAdder sent it. Look through the contacts of each bucket before you tick it."
          : "The contacts an earlier Make live left in the archive: their bucket was not ticked. Look through them, then tick a bucket below to bring it in."}
        {" "}A row that says it stays in the archive is not brought in, whatever you tick. Nothing here changes until you press Make live.
      </p>
      <SectionTabs name="jobadder-waiting" label="What is waiting" active={tab} onChange={setTab}
        sections={ENTITIES.map((e) => ({ id: e, label: ENTITY_LABEL[e], count: counts[e], content: <WaitingKind entity={e} /> }))} />
    </section>
  );
}
