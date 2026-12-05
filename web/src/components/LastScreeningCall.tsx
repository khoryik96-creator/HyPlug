// The last screening call beside an update call (1.133.6): what was said on
// it (as questions and answers) and the salary given on it, to refer to while
// calling again. Folded open; nothing when there was none, or for a role that
// may not read notes.
import { useQuery } from "@tanstack/react-query";

import { api, type Permission, unwrap } from "../api/client";
import { notesKey } from "../api/keys";
import { CallQA } from "./callLines";
import { useCallSalaries } from "./cvEditor/CallSalary";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";
import { fullWhen, shortWhen } from "./when";

export function LastScreeningCall({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const canRead = permissions.includes("notes:read");
  const notes = useQuery({
    queryKey: notesKey("candidate", candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType: "candidate", subjectId: candidateId } } })),
    enabled: canRead,
  });
  const salaries = useCallSalaries(candidateId);
  // Newest first: the first screening note is the last call.
  const last = notes.data?.items.find((n) => n.kind === "screening");
  if (!canRead || !last) return null;
  const salary = salaries.get(last.id);
  return (
    <details className="panel last-screening" open>
      <summary>
        <strong>Last screening call</strong>{" "}
        <span className="muted small" title={fullWhen(last.createdAt)}>{shortWhen(last.createdAt)} · {last.authorName}{last.sensitive && " · 🔒"}</span>
      </summary>
      <CallQA body={last.body} />
      {salary && <ScreeningSalarySnapshot value={salary} />}
    </details>
  );
}
