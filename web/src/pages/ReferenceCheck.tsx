import { useQuery } from "@tanstack/react-query";

import { api, type Permission, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { candidateShowsSalary } from "../api/salaryShown";
import { useCallItems } from "../components/CallItems";
import { CallNoteForm } from "../components/CallNoteForm";
import { ErrorMessage } from "../components/ErrorMessage";
import { useTabName } from "../components/openRecords";

/** A reference check: the questions set in Settings > Reference check, saved as a note on the candidate. */
export function ReferenceCheck({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const candidate = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    refetchOnWindowFocus: (q) => !candidateShowsSalary(q.state.data),
  });
  useTabName(`#/candidates/${candidateId}`, candidate.data?.fullName); // opened here first, its tab is named too
  useCallItems("reference_check"); // the company's questions load with the page, before a call can be sorted into them
  const c = candidate.data;
  if (!c) return candidate.error ? <ErrorMessage error={candidate.error} /> : <p className="muted">Loading…</p>;
  return (
    <main className="roomy">
      <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
      <h2>Reference check: {c.fullName}</h2>
      <CallNoteForm subjectType="candidate" subjectId={candidateId} subjectName={c.fullName} kind="reference" list="reference_check"
        label="Reference check" saveLabel="Save the reference check"
        keptLine="Reference call: the whole call is kept as a sensitive note." permissions={permissions} />
    </main>
  );
}
