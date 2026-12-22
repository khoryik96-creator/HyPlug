// A Waiting list contact's bucket and why (1.254.0), and their history.
import type { Schemas } from "../../api/client";
import { BUCKET } from "./buckets";

export type Item = Schemas["JobadderWaitingItem"];

/** A contact's jobs and placements: "2 jobs · 1 placement" (null: not sorted yet). */
export function history(it: Item): string {
  if (it.jobs === null || it.placements === null) return "";
  const n = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? "" : "s"}`;
  return `${n(it.jobs, "job")} · ${n(it.placements, "placement")}`;
}

/** Where a contact landed and why, as a cell. */
export function BucketCell({ item }: { item: Item }) {
  if (!item.bucket) return <span className="muted small">Not sorted yet</span>;
  return (
    <>
      <span className={`badge jobadder-bucket ${item.bucket}`}>{BUCKET[item.bucket].label}</span>
      {item.keptBack && <span className="muted small"> left in the archive by an earlier Make live</span>}
      {item.reasons.length > 0 && <span className="jobadder-waiting-why small">{item.reasons.join("; ")}</span>}
    </>
  );
}

