// Settings › JobAdder import's Waiting list (1.254.0): the companies,
// contacts, jobs and placements waiting in the archive until Make live, a
// tab each with its count. A record can be corrected here before it goes
// live, made live by itself (1.271.0), or left out of it (and put back). Shown whenever anything is waiting
// or left out: also after a Make live, for what it left in the archive.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "../ErrorMessage";
import { SectionTabs } from "../SectionTabs";
import { ENTITIES, type Entity, ENTITY_LABEL, RUN_GOING, useWaitingCounts, waitingKey } from "./waitingQuery";
import { WaitingKind } from "./WaitingKind";
import "./waiting.css";

/** holding: an import is held until Make live (else only what an earlier one left, or was put back since, can wait). */
export function WaitingList({ running, holding }: { running: boolean; holding: boolean }) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Entity>("contacts");
  const first = useWaitingCounts();
  const wasRunning = useRef(running);
  useEffect(() => { // a run finished: what waits may have changed
    if (wasRunning.current && !running) void client.invalidateQueries({ queryKey: waitingKey });
    wasRunning.current = running;
  }, [running, client]);
  // A reading that failed once something was read leaves the list as it is: a form open in it is never lost.
  if (first.error && !first.data) return <section className="panel" aria-label="Waiting list"><h3>Waiting list</h3><ErrorMessage error={first.error} /></section>;
  if (first.isPending && holding) return <section className="panel" aria-label="Waiting list" aria-busy="true"><h3>Waiting list</h3><p className="muted">Loading…</p></section>;
  if (!first.data) return null;
  const { counts, leftOut } = first.data;
  if (ENTITIES.every((e) => counts[e] === 0 && leftOut[e] === 0)) return null;
  return (
    <section className="panel jobadder-waiting" aria-label="Waiting list">
      <h3>Waiting list</h3>
      <p className="muted small">
        {holding ? "What Make live would bring into HyPlug." : "What is still waiting in the archive after an earlier Make live."}
        {" "}Tick the ones you want and press Make live to bring in only those, or bring in everything under Make it live, below.
        {" "}Open a row to correct its details, or leave out what you do not want: it stays in the archive and can be put back.
        {" "}A row that says it stays in the archive is not brought in, whatever you tick.
        {" "}{holding ? "Nothing goes into HyPlug until you press Make live."
          : "What waits here goes into HyPlug only when you press Make live; what is new in a later upload goes live by itself, unless its company or job waits here."}
      </p>
      <ErrorMessage error={first.error} />
      {running && <p className="muted small" role="note">{RUN_GOING}</p>}
      <SectionTabs name="jobadder-waiting" label="What is waiting" active={tab} onChange={setTab}
        sections={ENTITIES.map((e) => ({
          id: e, label: ENTITY_LABEL[e], count: counts[e],
          content: <WaitingKind entity={e} waiting={counts[e]} leftOut={leftOut[e]} running={running} saidAbove={first.error} />,
        }))} />
    </section>
  );
}
