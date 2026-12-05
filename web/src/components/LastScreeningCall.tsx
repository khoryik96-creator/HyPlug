// The last screening call beside an update call (1.133.6): what was said on
// it (as questions and answers) and the salary given on it, to refer to while
// calling again. The last by the day the call was held (a call logged later
// for an earlier day says so in its first line). Folded open; nothing when
// there was none, or for a role that may not read notes.
import { useQuery } from "@tanstack/react-query";

import { api, type Note, type Permission, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { CallQA } from "./callLines";
import { useCallSalaries } from "./cvEditor/CallSalary";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";
import { fullWhen, shortWhen } from "./when";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day a screening call was held: its "Call on 2 Dec 2026 by …" line, or the day it was written. */
export function heldOn(note: Note): string {
  const m = /^Call on (\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) by /.exec(note.body);
  const month = m ? MONTHS.indexOf(m[2] ?? "") + 1 : 0;
  if (m && month > 0) return `${m[3] ?? ""}-${String(month).padStart(2, "0")}-${(m[1] ?? "").padStart(2, "0")}`;
  return note.createdAt.slice(0, 10);
}

/** The screening note of the call held last (written last, among calls held the same day). */
export function lastScreening(notes: Note[]): Note | undefined {
  let last: Note | undefined;
  for (const n of notes) {
    if (n.kind !== "screening") continue;
    if (!last || heldOn(n) > heldOn(last) || (heldOn(n) === heldOn(last) && n.createdAt > last.createdAt)) last = n;
  }
  return last;
}

export function LastScreeningCall({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const canRead = permissions.includes("notes:read");
  const notes = useQuery({
    queryKey: notesKey("candidate", candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType: "candidate", subjectId: candidateId } } })),
    enabled: canRead,
  });
  const last = lastScreening(notes.data?.items ?? []);
  // Its salary only when it is shown (a salary view is counted): a note there, and a role that sees salaries.
  const salaries = useCallSalaries(candidateId, canRead && !!last && permissions.includes("candidates.compensation:read"));
  if (!canRead || !last) return null;
  const salary = salaries.get(last.id);
  const hidden = notes.data?.hiddenSensitive ?? 0;
  return (
    <details className="panel last-screening" open>
      <summary>
        <strong>Last screening call</strong>{" "}
        <span className="muted small" title={fullWhen(last.createdAt)}>{shortWhen(last.createdAt)} · {last.authorName}{last.sensitive && " · 🔒"}</span>
      </summary>
      <CallQA body={last.body} />
      {salary && <ScreeningSalarySnapshot value={salary} />}
      {hidden > 0 && <p className="muted small">Some notes are sensitive and hidden for your role: a later screening call may be among them.</p>}
    </details>
  );
}
