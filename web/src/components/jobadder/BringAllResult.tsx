// How the last Bring in everyone went (1.261.0): the totals, and who was not
// brought in with why, until the next one starts.
import { formatWhen } from "../../labels";
import { type BringRun, cvsText, endedText } from "./bringEveryone";
import { Counts, whoText } from "./BringAllProgress";
import { BringAllRefused } from "./BringAllRefused";

export function BringAllResult({ run }: { run: BringRun }) {
  return (
    <div className="bring-all-result">
      <p><b>{endedText(run)}</b></p>
      <Counts run={run} />
      {run.refused > 0 && <BringAllRefused key={run.id} run={run} open />}
      {cvsText(run) && <p className="muted small">{cvsText(run)}</p>}
      <p className="muted small">{whoText(run)}{run.endedAt && ` Ended ${formatWhen(run.endedAt)}.`}</p>
    </div>
  );
}
