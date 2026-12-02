import { useQuery } from "@tanstack/react-query";

import { api, type Permission, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { candidateShowsSalary } from "../api/salaryShown";
import { type CallList, useCallItems } from "../components/CallItems";
import { CallNoteForm } from "../components/CallNoteForm";
import { ErrorMessage } from "../components/ErrorMessage";
import { useTabName } from "../components/openRecords";

/** The calls with a candidate written up in sections from Settings › Dropdowns (the screening call has its own form). */
export const CANDIDATE_CALLS = {
  reference: { kind: "reference", list: "reference_check", label: "Reference check", kept: "Reference call", path: "reference-check" },
  update: { kind: "update_call", list: "candidate_update_call", label: "Update call", kept: "Update call", path: "update-call" },
} as const satisfies Record<string, { kind: "reference" | "update_call"; list: CallList; label: string; kept: string; path: string }>;
export type CandidateCallType = keyof typeof CANDIDATE_CALLS;

/** A call with a candidate, saved as a note on them: a reference check, or an update call. */
export function CandidateCall({ candidateId, type, permissions }: { candidateId: string; type: CandidateCallType; permissions: Permission[] }) {
  const candidate = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    refetchOnWindowFocus: (q) => !candidateShowsSalary(q.state.data),
  });
  useTabName(`#/candidates/${candidateId}`, candidate.data?.fullName); // opened here first, its tab is named too
  const call = CANDIDATE_CALLS[type];
  useCallItems(call.list); // the company's sections load with the page, before a call can be sorted into them
  const c = candidate.data;
  if (!c) return candidate.error ? <ErrorMessage error={candidate.error} /> : <p className="muted">Loading…</p>;
  return (
    <main className="roomy">
      <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
      <h2>{call.label}: {c.fullName}</h2>
      <CallNoteForm key={type} subjectType="candidate" subjectId={candidateId} subjectName={c.fullName} kind={call.kind} list={call.list}
        label={call.label} saveLabel={`Save the ${call.label.toLowerCase()}`}
        keptLine={`${call.kept}: the whole call is kept as a sensitive note.`} permissions={permissions} />
    </main>
  );
}

/** A reference check: the questions set in Settings › Dropdowns, saved as a note on the candidate. */
export function ReferenceCheck({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  return <CandidateCall candidateId={candidateId} type="reference" permissions={permissions} />;
}
