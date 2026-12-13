// "Add all 4 fits" over the possible candidates the AI scope check said fit
// (1.188.0): they go on the job at its first stage, in one click; anyone on it
// already is skipped, and the line says so. With no fits (another tab, or
// after adding them) only that line shows.
import { useState } from "react";

import { type AddedToJob, addedText, useAddManyToJob } from "../addToJob";
import { ErrorMessage } from "../ErrorMessage";

export function AddAllFits({ jobId, candidateIds, onAdded }: { jobId: string; candidateIds: string[]; onAdded: () => Promise<void> }) {
  const add = useAddManyToJob();
  const [done, setDone] = useState<AddedToJob | null>(null);
  return (
    <div className="pc-bulk">
      {candidateIds.length > 0 && (
        <button type="button" className="primary" disabled={add.isPending} onClick={() => {
          setDone(null);
          add.mutate({ jobId, candidateIds }, { onSuccess: (r) => { setDone(r); void onAdded(); } });
        }}>
          {add.isPending ? "Adding…" : candidateIds.length === 1 ? "Add the fit to this job" : `Add all ${String(candidateIds.length)} fits to this job`}
        </button>
      )}
      {done && <span role="status" className="small">{addedText(done)}</span>}
      <ErrorMessage error={add.error} />
    </div>
  );
}
