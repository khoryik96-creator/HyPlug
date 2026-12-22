// Settings › JobAdder import's Waiting list (1.254.0): the companies,
// contacts, jobs and placements waiting in the archive until Make live, a
// tab each with its count. Read-only: it helps decide which contacts'
// buckets to tick. Shown whenever anything is waiting.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "../ErrorMessage";
import { SectionTabs } from "../SectionTabs";
import { type Entity, ENTITY_LABEL, waitingKey, waitingQuery } from "./waitingQuery";
import { WaitingKind } from "./WaitingKind";
import "./waiting.css";

const ENTITIES = Object.keys(ENTITY_LABEL) as Entity[];

export function WaitingList({ running }: { running: boolean }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Entity>("contacts");
  // The counts come with every page; this is the Contacts tab's first page, read once for both.
  const first = useQuery(waitingQuery("contacts", "", "", 0));
  const wasRunning = useRef(running);
  useEffect(() => { // a run finished: what waits may have changed
    if (wasRunning.current && !running) void client.invalidateQueries({ queryKey: waitingKey });
    wasRunning.current = running;
  }, [running, client]);
  if (first.error) return <section className="panel" aria-label="Waiting list"><h3>Waiting list</h3><ErrorMessage error={first.error} /></section>;
  const counts = first.data?.counts;
  if (!counts || ENTITIES.every((e) => counts[e] === 0)) return null;
  return (
    <section className="panel jobadder-waiting" aria-label="Waiting list">
      <h3>Waiting list</h3>
      <p className="muted small">What Make live would bring into HyPlug, as JobAdder sent it. Look through the contacts of each bucket before you tick it. Nothing here changes until you press Make live.</p>
      <SectionTabs name="jobadder-waiting" label="What is waiting" active={tab} onChange={setTab}
        sections={ENTITIES.map((e) => ({ id: e, label: ENTITY_LABEL[e], count: counts[e], content: <WaitingKind entity={e} /> }))} />
    </section>
  );
}
