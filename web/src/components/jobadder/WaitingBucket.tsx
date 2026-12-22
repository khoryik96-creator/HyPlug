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

const IN_BIN: Record<Item["entity"], string> = {
  companies: "it is in HyPlug’s Bin", contacts: "they or their company are in HyPlug’s Bin",
  jobs: "its company or contact is in HyPlug’s Bin", placements: "its job, company or contact is in HyPlug’s Bin",
};

/** Why Make live would leave a record in the archive ("": it goes live). */
export function stays(it: Item): string {
  switch (it.stays) {
    case null: return "";
    case "in_bin": return IN_BIN[it.entity];
    case "no_company": return it.entity === "contacts" ? "they have no company that goes live" : "it has no company that goes live";
    case "no_job": return "it has no job that goes live";
    case "no_start_date": return "it has no start date";
    case "company_left_out": return it.entity === "contacts" ? "their company is left out" : "its company is left out";
    case "job_left_out": return "its job is left out";
  }
}

/** What a row says under its name: that it stays, or whose details are gone. */
export function Notes({ item }: { item: Item }) {
  const why = stays(item);
  return (
    <>
      {item.forgotten && <span className="jobadder-waiting-note small">Candidate deleted for good in HyPlug</span>}
      {why && <span className="jobadder-waiting-note stays small">Stays in the archive: {why}</span>}
    </>
  );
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

