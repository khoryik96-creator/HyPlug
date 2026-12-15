// Bring many into HyPlug at once (1.205.0), from the archive list: the ones
// ticked, or everyone the search and filter find (up to 200). Each goes
// through the same duplicate check as bringing one in, as the recruiter who
// asked: those already in HyPlug join their candidate, the rest are made,
// and those the check refuses are listed with why. It runs in the
// background; this shows how far it got and then what it did.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidatesKey, jobadderKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import type { ArchiveShow } from "./jobadder";

type Batch = Schemas["JobadderBringBatch"];
const LIMIT = 200;
const working = (b: Batch | undefined) => b?.status === "queued" || b?.status === "running";

/** What a finished batch did, in words. */
export function batchText(b: Batch): string {
  const done = b.made + b.joined + b.refused;
  if (working(b)) return `Bringing them in: ${String(done)} of ${String(b.total)} done…`;
  const said = [`${String(b.made)} made as new candidates`, `${String(b.joined)} joined to candidates already in HyPlug`, `${String(b.refused)} refused`];
  if (b.status === "failed") return `Stopped after ${String(done)} of ${String(b.total)}: ${b.error ?? "something went wrong"}. ${said.join(", ")}.`;
  return `Done: ${said.join(", ")}.`;
}

function Results({ batch }: { batch: Batch }) {
  const refused = batch.results.filter((r) => r.outcome === "refused");
  return (
    <>
      {refused.length > 0 && (
        <ul className="archive-refused" aria-label="Refused">
          {refused.map((r) => <li key={r.personId}><a href={`#/jobadder/${r.personId}`}>{r.fullName}</a>: {r.message ?? "refused"}</li>)}
        </ul>
      )}
      {batch.results.length > refused.length && (
        <details>
          <summary className="small">Who was brought in</summary>
          <ul className="archive-brought">
            {batch.results.filter((r) => r.outcome !== "refused").map((r) => (
              <li key={r.personId}>
                <a href={`#/candidates/${r.candidateId ?? ""}`}>{r.fullName}</a>{" "}
                <span className="muted small">{r.outcome === "joined" ? "joined the candidate they were" : "made a candidate"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function BringMany({ selected, q, show, onStarted }: { selected: string[]; q: string; show: ArchiveShow; onStarted: () => void }) {
  const client = useQueryClient();
  const [batchId, setBatchId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: async (body: Schemas["JobadderBringBatchIn"]) => unwrap(await api.POST("/v1/jobadder/bring-batches", { body })),
    onSuccess: (b) => { setBatchId(b.id); onStarted(); },
  });
  const batch = useQuery({
    queryKey: [...jobadderKey, "batch", batchId],
    queryFn: async () => unwrap(await api.GET("/v1/jobadder/bring-batches/{batchId}", { params: { path: { batchId: batchId ?? "" } } })),
    enabled: batchId !== null,
    initialData: start.data,
    refetchInterval: (query) => (working(query.state.data) ? 2000 : false),
  });
  const b = batch.data;
  const busy = start.isPending || working(b);
  const ended = b && !working(b) ? b.id : null;
  const over = selected.length - LIMIT; // one batch brings in at most LIMIT
  // Once it ends, the list and candidates show who came in.
  useEffect(() => {
    if (!ended) return;
    void client.invalidateQueries({ queryKey: candidatesKey });
    void client.invalidateQueries({ queryKey: jobadderKey, predicate: (x) => x.queryKey[1] !== "batch" });
  }, [ended, client]);
  return (
    <div className="panel archive-bring-many">
      <div className="row">
        <button type="button" className="primary" disabled={busy || selected.length === 0 || over > 0}
          onClick={() => { start.mutate({ personIds: selected }); }}>
          Bring in selected{selected.length > 0 ? ` (${String(selected.length)})` : ""}
        </button>
        <button type="button" disabled={busy} onClick={() => { start.mutate({ matching: { q, show } }); }}>
          Bring in all matching (up to {LIMIT})
        </button>
        {over > 0 && <span className="small" role="alert">At most {LIMIT} at once: untick {over}.</span>}
        <span className="muted small">Each goes through the duplicate check: those already in HyPlug join their candidate, the rest are made.</span>
      </div>
      {start.error && <ErrorMessage error={start.error} />}
      {batch.error && <ErrorMessage error={batch.error} />}
      {b && (
        <div role="status">
          <p>{batchText(b)}</p>
          <Results batch={b} />
        </div>
      )}
    </div>
  );
}
