import { useQuery } from "@tanstack/react-query";

import { api, type Permission, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { Assistant } from "../components/Assistant";
import { CallCv } from "../components/CallCv";
import { ErrorMessage } from "../components/ErrorMessage";
import { ScreeningCalls } from "../components/ScreeningCalls";
import { ScreeningForm } from "../components/ScreeningForm";
import { candidateShowsSalary } from "../api/salaryShown";
import { useTabName } from "../components/openRecords";

/** A screening call: the CV (or a job's description) on one side, the call's notes and questions on the other, with the AI assistant. */
export function ScreeningCall({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const candidate = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    refetchOnWindowFocus: (q) => !candidateShowsSalary(q.state.data),
  });
  useTabName(`#/candidates/${candidateId}`, candidate.data?.fullName); // opened here first, its tab is named too

  const c = candidate.data;
  if (!c) return candidate.error ? <ErrorMessage error={candidate.error} /> : <p className="muted">Loading…</p>;
  return (
    <main className="wide">
      <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
      <h2>Screening call: {c.fullName}</h2>
      <div className="screening">
        <CallCv candidateId={candidateId} permissions={permissions} />
        <div className="screening-side">
          {permissions.includes("candidates:update")
            ? <ScreeningForm key={c.id} candidate={c} permissions={permissions} />
            : <p className="muted">Your role may not update candidates.</p>}
          <ScreeningCalls candidateId={c.id} permissions={permissions} />
          <Assistant subjectType="candidate" subjectId={c.id} permissions={permissions} />
        </div>
      </div>
    </main>
  );
}
