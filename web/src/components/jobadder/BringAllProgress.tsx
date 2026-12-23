// How far Bring in everyone is (1.261.0), for every owner and admin: x of y,
// made, joined and not brought in, about how long is left, who started it and
// whose the new candidates are, and Pause, Go on and Stop (asked once). The
// server goes on without this page; with the server out of reach it says so.
import { useMutation, type UseQueryResult, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { ApiError } from "../../api/client";
import { formatWhen } from "../../labels";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { answered, type BringChange, type BringRun, bringRunKey, changeBringAll, count, cvsText, doneOf, going, leftText, nowText, num, oncePressed, ownersText, stillText, tooLate } from "./bringEveryone";
import { BringAllRefused } from "./BringAllRefused";

/** Made, joined and not brought in. */
export function Counts({ run }: { run: BringRun }) {
  return (
    <ul className="bring-all-counts" aria-label="So far">
      <li><b>{num(run.made)}</b> new {run.made === 1 ? "candidate" : "candidates"}</li>
      <li><b>{num(run.joined)}</b> joined to a candidate already here</li>
      <li><b>{num(run.refused)}</b> not brought in</li>
    </ul>
  );
}

/** What is worth a look afterwards: the new ones who may be someone else here, and the CVs left. */
export function ToLookAt({ run }: { run: BringRun }) {
  return (
    <>
      {run.toReview > 0 && (
        <p className="small">
          {count(run.toReview, "new candidate has", "new candidates have")} the email or phone of someone with another name: see <a href="#/candidates/duplicates">Possible duplicates</a>.
        </p>
      )}
      {leftText(run) && <p className="muted small">{leftText(run)}</p>}
      {cvsText(run) && <p className="muted small">{cvsText(run)}</p>}
    </>
  );
}

/** "Paused by Dana Lim"; paused by itself, why is said below. */
const pausedBy = (run: BringRun) => `Paused${run.pausedBy ? ` by ${run.pausedBy.you ? "you" : run.pausedBy.name}` : ""}`;

/** What stopping leaves where. */
function stopText(run: BringRun): string {
  const came = run.made + run.joined;
  const stay = came === 0 ? "" : came === 1 ? "The one brought in so far stays in HyPlug. " : `The ${num(came)} brought in so far stay in HyPlug. `;
  return `${stay}${count(run.left, "person is", "people are")} left: they stay in the archive, and you can press Bring in everyone again later.`;
}

/** Who started it, and whose the new candidates are. */
export function whoText(run: BringRun): string {
  return `Started by ${run.startedBy.you ? "you" : run.startedBy.name} on ${formatWhen(run.startedAt)}. ${ownersText(run)}`.trimEnd();
}

export function BringAllProgress({ run, read, canStart, onChanged }: {
  run: BringRun; read: Pick<UseQueryResult<BringRun | null>, "error" | "fetchStatus" | "dataUpdatedAt">; canStart: boolean; onChanged: (r: BringRun) => void;
}) {
  const client = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const sent = useRef(false); // a double click is one press
  const change = useMutation({
    networkMode: "always",
    mutationFn: (to: BringChange) => oncePressed(changeBringAll(run.id, to)),
    onSuccess: (r) => { setStopping(false); onChanged(r); },
    onError: (e) => { if (tooLate(e)) setStopping(false); void client.invalidateQueries({ queryKey: bringRunKey }); }, // it ended meanwhile, or the answer got lost
    onSettled: () => { sent.current = false; },
  });
  const paused = run.status === "paused";
  const done = doneOf(run);
  const percent = run.total > 0 ? Math.min(100, Math.floor((done * 100) / run.total)) : 0;
  const lost = read.fetchStatus === "paused" || (read.error !== null && !(read.error instanceof ApiError));
  const still = stillText(run, read.dataUpdatedAt);
  const press = (to: BringChange) => {
    if (sent.current) return;
    sent.current = true;
    change.mutate(to);
  };
  const doing = change.isPending ? change.variables : null;
  const error = tooLate(change.error) ? null : answered(change.error);
  return (
    <div className="bring-all-progress">
      <p className="bring-all-head">
        <span><b>{num(done)} of {count(run.total, "person", "people")}</b> done ({percent}%)</span>
        <span className={paused ? "badge bring-all-paused" : "muted"}>{paused ? pausedBy(run) : nowText(run)}</span>
      </p>
      <progress className={paused ? "paused" : undefined} max={Math.max(1, run.total)} value={done} aria-label="People done" />
      <Counts run={run} />
      {paused && !run.pausedBy && run.pausedMessage && <p className="bring-all-warning">{run.pausedMessage}</p>}
      {lost && <p className="bring-all-warning">HyPlug cannot be reached just now, so these numbers may be old. Nothing is lost: it goes on by itself.</p>}
      {!lost && read.error && <ErrorMessage error={read.error} />}
      {!lost && still && <p className="bring-all-warning">{still} <a href="#/system">Settings › System</a>.</p>}
      <div className="row bring-all-actions">
        {(!paused || canStart) && (
          <button type="button" className={paused ? "primary" : undefined} aria-disabled={change.isPending} onClick={() => { press(paused ? "resume" : "pause"); }}>
            {doing === "pause" ? "Pausing…" : doing === "resume" ? "Going on…" : paused ? "Go on" : "Pause"}
          </button>
        )}
        <button type="button" className="danger-quiet" aria-disabled={change.isPending} onClick={() => { if (!change.isPending) { change.reset(); setStopping(true); } }}>Stop…</button>
        {paused && canStart && !run.runsAs.you && <span className="muted small">If you press Go on, the new candidates from then on are yours.</span>}
        {paused && !canStart && <span className="muted small">Someone whose role may add candidates can go on with it.</span>}
      </div>
      {!stopping && <ErrorMessage error={error} />}
      {run.refused > 0 && <BringAllRefused run={run} />}
      <ToLookAt run={run} />
      <p className="muted small">{whoText(run)}{going(run) && " You can close this page or keep working: it goes on by itself, also after HyPlug is updated."}</p>
      {stopping && (
        <QuickAddDialog title="Stop bringing everyone in?" onClose={() => { if (!change.isPending) setStopping(false); }}>
          <p>{stopText(run)}</p>
          {!paused && <p>To take a break only, press Pause instead.</p>}
          <ErrorMessage error={error} />
          <div className="row">
            <button type="button" className="danger" disabled={change.isPending} onClick={() => { press("stop"); }}>{doing === "stop" ? "Stopping…" : "Stop"}</button>
            <button type="button" disabled={change.isPending} onClick={() => { setStopping(false); }}>Cancel</button>
          </div>
        </QuickAddDialog>
      )}
    </div>
  );
}
