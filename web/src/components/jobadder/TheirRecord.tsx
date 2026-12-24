// On a candidate's CV tab (1.262.0): the JobAdder record they came from, where
// what did not come along is (older CVs, salary, the files of their notes).
// Shown only for someone from the archive, to those who may open it.
import { useQuery } from "@tanstack/react-query";

import { jobadderKey } from "../../api/keys";
import { archiveHref, recordsOf } from "./jobadder";

export function TheirJobAdderRecord({ candidateId }: { candidateId: string }) {
  const records = useQuery({ queryKey: [...jobadderKey, "of", candidateId], queryFn: () => recordsOf(candidateId) }).data ?? [];
  if (records.length === 0) return null;
  return (
    <p className="muted small their-jobadder-record">
      From JobAdder. Older CVs, salary and files of notes that did not come along are in their JobAdder {records.length === 1 ? "record" : "records"}:{" "}
      {records.map((r, i) => <span key={r.id}>{i > 0 && ", "}<a href={archiveHref(r.id)}>{r.fullName} ({r.jobadderId})</a></span>)}
    </p>
  );
}
