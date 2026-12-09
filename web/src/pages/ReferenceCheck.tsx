import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Permission, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { candidateShowsSalary } from "../api/salaryShown";
import { CallCv } from "../components/CallCv";
import { type CallList, useCallItems } from "../components/CallItems";
import { CallNoteForm } from "../components/CallNoteForm";
import { ErrorMessage } from "../components/ErrorMessage";
import { LastScreeningCall } from "../components/LastScreeningCall";
import { useTabName } from "../components/openRecords";
import { ReferenceFileForm } from "../components/ReferenceFileForm";
import { mayRecordReferenceFile } from "../components/referenceFiles";

/** The calls with a candidate written up in sections from Settings › Dropdowns (the screening call has its own form). */
export const CANDIDATE_CALLS = {
  reference: { kind: "reference", list: "reference_check", label: "Reference check", kept: "Reference call", what: "call", path: "reference-check" },
  update: { kind: "update_call", list: "candidate_update_call", label: "Update call", kept: "Update call", what: "call", path: "update-call" },
  interview: { kind: "internal_interview", list: "candidate_internal_interview", label: "Internal interview", kept: "Internal interview", what: "interview", path: "internal-interview" },
} as const satisfies Record<string, { kind: "reference" | "update_call" | "internal_interview"; list: CallList; label: string; kept: string; what: string; path: string }>;
export type CandidateCallType = keyof typeof CANDIDATE_CALLS;

/** A call with a candidate, saved as a note on them: a reference check, an update call, or an internal interview. */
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
  const form = (
    <CallNoteForm key={type} subjectType="candidate" subjectId={candidateId} kind={call.kind} list={call.list}
      label={call.label} saveLabel={`Save the ${call.label.toLowerCase()}`}
      keptLine={`${call.kept}: the whole ${call.what} is kept as a sensitive note.`} permissions={permissions} />
  );
  // An update call and an internal interview have the CV beside them, as the screening call does (1.125.0); a reference
  // check is about the referee's word.
  if (type !== "reference") {
    return (
      <main className="wide">
        <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
        <h2>{call.label}: {c.fullName}</h2>
        <div className="screening">
          <CallCv candidateId={candidateId} canSeeCv={permissions.includes("documents:read")} />
          <div className="screening-side">
            {/* What was said on the last screening call, to refer to (1.133.6). */}
            <LastScreeningCall candidateId={candidateId} permissions={permissions} />
            {form}
          </div>
        </div>
      </main>
    );
  }
  return (
    <main className="roomy">
      <a href={`#/candidates/${candidateId}`}>← {c.fullName}</a>
      <h2>{call.label}: {c.fullName}</h2>
      <ReferenceWay candidateId={candidateId} permissions={permissions} form={form} />
    </main>
  );
}

/**
 * A reference check written up, or recorded from the file the referee sent instead (1.157.0). The write-up stays
 * open underneath (hidden), so going to the file and back keeps what was typed or recorded.
 */
function ReferenceWay({ candidateId, permissions, form }: { candidateId: string; permissions: Permission[]; form: ReactNode }) {
  const [way, setWay] = useState<"write" | "file">("write");
  if (!mayRecordReferenceFile(permissions)) return form; // the file is a sensitive note: only for roles that read them
  const choice = (to: typeof way, label: string) => (
    <button type="button" aria-pressed={way === to} className={way === to ? "on" : undefined} onClick={() => { setWay(to); }}>{label}</button>
  );
  return (
    <>
      <div className="segmented reference-way" role="group" aria-label="How to record the reference check">
        {choice("write", "Write it up")}
        {choice("file", "Upload a file instead")}
      </div>
      {way === "file" && <ReferenceFileForm candidateId={candidateId} />}
      <div hidden={way === "file"}>{form}</div>
    </>
  );
}

/** A reference check: the questions set in Settings › Dropdowns, saved as a note on the candidate. */
export function ReferenceCheck({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  return <CandidateCall candidateId={candidateId} type="reference" permissions={permissions} />;
}
