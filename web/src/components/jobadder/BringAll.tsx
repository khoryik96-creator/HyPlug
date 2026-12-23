// Bring in everyone (1.261.0), on the JobAdder archive's page, for owners and
// admins, apart from the ones ticked and the 200 found (BringMany): the
// button with how many are left, how far a run is (for every owner and admin,
// whoever started it, in any browser, also the next day), and how the last
// one went. The work is the server's: this page only starts it and looks.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { candidatesKey, jobadderKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { answered, bringPlanKey, type BringRun, bringRunKey, count, getBringPlan, getBringRun, lookAgain, num, oncePressed, saidAloud, startBringAll, tooLate, underWay } from "./bringEveryone";
import { BringAllProgress } from "./BringAllProgress";
import { BringAllQuestion } from "./BringAllQuestion";
import { BringAllResult } from "./BringAllResult";
import "./bring-all.css";

/** canStart: the role may add candidates too (without it, a run is only seen, paused and stopped). */
export function BringAll({ canStart }: { canStart: boolean }) {
  const client = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState(false);
  const [moved, setMoved] = useState(0); // the button pressed is gone: the keyboard goes on from the heading
  const read = useQuery({ queryKey: bringRunKey, queryFn: getBringRun, refetchInterval: (q) => lookAgain(q.state.data) });
  const run = read.data;
  const busy = run ? underWay(run) : false;
  const over = () => { setAsking(false); setMoved((n) => n + 1); };
  if (busy && asking) over(); // a colleague started it while the question was open: it does not come back when the run ends
  const plan = useQuery({ queryKey: bringPlanKey, queryFn: getBringPlan, enabled: canStart && run !== undefined && !busy });
  const show = (r: BringRun) => { client.setQueryData(bringRunKey, r); };
  const sent = useRef(false); // a double click is one press: the button is only drawn as waiting a moment later
  const start = useMutation({
    networkMode: "always", // offline: said at once, never started later by itself
    mutationFn: () => oncePressed(startBringAll()),
    onSuccess: (r) => { show(r); over(); },
    // Someone else pressed it first, or the answer got lost: whether it runs is read again.
    onError: async (e) => {
      const again = client.invalidateQueries({ queryKey: bringRunKey });
      if (tooLate(e)) { await again; over(); }
      else void client.invalidateQueries({ queryKey: bringPlanKey });
    },
    onSettled: () => { sent.current = false; },
  });
  const press = () => {
    if (sent.current) return;
    sent.current = true;
    start.mutate();
  };
  const ask = () => {
    start.reset();
    setAsking(true);
    void Promise.all([read.refetch(), plan.refetch()]); // as it is now: a colleague may have started it
  };
  useEffect(() => { if (moved > 0) heading.current?.focus(); }, [moved]);
  // Once it ends, the list, the candidates and who is left are read again.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !busy) {
      void client.invalidateQueries({ queryKey: candidatesKey });
      void client.invalidateQueries({ queryKey: jobadderKey, predicate: (q) => q.queryKey[1] !== "batch" && q.queryKey[1] !== bringRunKey[1] });
    }
    was.current = busy;
  }, [busy, client]);

  const left = plan.data?.people;
  if (run === null && (!canStart || left === 0)) return null; // never run, and no one to bring in
  const beaten = busy && run && tooLate(start.error) && !run.startedBy.you;
  return (
    <section className="panel bring-all" aria-label="Bring in everyone">
      <h3 ref={heading} tabIndex={-1} className={run ? undefined : "visually-hidden"}>{busy ? "Bringing everyone in" : "Bring in everyone"}</h3>
      {run === undefined && (read.error ? <ErrorMessage error={read.error}><Again onClick={() => { void read.refetch(); }} /></ErrorMessage> : <p className="muted">Loading…</p>)}
      {run && <p className="visually-hidden" role="status">{saidAloud(run)}</p>}
      {beaten && <p className="small">{run.startedBy.name} pressed it just before you: this is the same run.</p>}
      {run && busy && <BringAllProgress run={run} read={read} canStart={canStart} onChanged={(r) => { show(r); if (!underWay(r)) setMoved((n) => n + 1); }} />}
      {run && !busy && <BringAllResult run={run} />}
      {run !== undefined && !busy && canStart && (
        <div className="bring-all-offer">
          {plan.isPending && <p className="muted">Counting who is left…</p>}
          {plan.error && !plan.data && <ErrorMessage error={plan.error}><Again onClick={() => { void plan.refetch(); }} /></ErrorMessage>}
          {left === 0 && <p className="muted small">No one is left in the archive.</p>}
          {left !== undefined && left > 0 && (
            <>
              <button type="button" className={run?.status === "done" ? undefined : "primary"} onClick={ask}>Bring in everyone ({num(left)})</button>
              <span className="muted small">{run
                ? `${count(left, "person is", "people are")} still in the archive: whoever could not be brought in is tried again.`
                : "Everyone left in the archive, in one go, in the background. HyPlug first says what it will do and asks."}</span>
            </>
          )}
        </div>
      )}
      {asking && plan.data && (
        <BringAllQuestion plan={plan.data} pending={start.isPending} error={answered(start.error)} onStart={press}
          onClose={() => { if (!start.isPending) setAsking(false); }} />
      )}
    </section>
  );
}

function Again({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick}>Try again</button>;
}
