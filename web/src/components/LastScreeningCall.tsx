// The last screening call beside an update call (1.133.6): what was said on
// it (as questions and answers) and the salary given on it, to refer to while
// calling again. The last by the day the call was held (a call logged later
// for an earlier day says so in its first line), and who made it. Folded
// open; nothing when there was none, or for a role that may not read notes.
import { useQuery } from "@tanstack/react-query";

import { api, type Note, type Permission, type Schemas, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { CallQA, callHeld, callWhenWho } from "./callLines";
import { useCallSalaries } from "./cvEditor/CallSalary";
import { localDay } from "./noteDates";
import { formatDay } from "../labels";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";
import { useCandidateCalls } from "./useCandidateCalls";

/**
 * The day a screening call was held: its "Call on 2 Dec 2026 by …" line, or the day it was written where the
 * agency is (timeZone, as the server tells a call of today; where you are without one).
 */
export function heldOn(note: Note, timeZone?: string): string {
  return callHeld(note.body)?.on ?? localDay(0, new Date(note.createdAt), timeZone);
}

/** The screening note of the call held last (written last, among calls held the same day). */
export function lastScreening(notes: Note[], timeZone?: string): Note | undefined {
  let last: Note | undefined, lastOn = "";
  for (const n of notes) {
    if (n.kind !== "screening") continue;
    const on = heldOn(n, timeZone);
    if (!last || on > lastOn || (on === lastOn && n.createdAt > last.createdAt)) [last, lastOn] = [n, on];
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
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 5 * 60_000, enabled: canRead });
  const zone = typeof me.data?.timeZone === "string" ? me.data.timeZone : undefined; // the agency's days
  const last = lastScreening(notes.data?.items ?? [], zone);
  // Its salary only when it is shown (a salary view is counted): a note there, and a role that sees salaries.
  const seesSalary = canRead && !!last && permissions.includes("candidates.compensation:read");
  const salaries = useCallSalaries(candidateId, seesSalary);
  const calls: unknown = useCandidateCalls(candidateId, seesSalary).data; // the same read
  const set = Array.isArray(calls) ? (calls as Schemas["ScreeningCallSummary"][]).find((c) => c.salaryRecorded) : undefined; // the profile's salary is from it
  if (!canRead || !last) return null;
  const salary = salaries.get(last.id);
  const hidden = notes.data?.hiddenSensitive ?? 0;
  const when = callWhenWho(last);
  return (
    <details className="panel last-screening" open>
      <summary>
        <strong>Last screening call</strong>{" "}
        <span className="muted small" title={when.title}>{when.text}{last.sensitive && " · 🔒"}</span>
      </summary>
      <CallQA body={last.body} mentions={last.mentions} />
      {salary && <ScreeningSalarySnapshot value={salary} />}
      {set?.kind === "update_call" && <p className="muted small">Salary updated since, on the update call of {formatDay(set.calledOn)} by {set.calledByName ?? "someone no longer here"}.</p>}
      {hidden > 0 && <p className="muted small">Some notes are sensitive and hidden for your role: a later screening call may be among them.</p>}
    </details>
  );
}
