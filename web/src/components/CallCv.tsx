// The candidate's CV beside a call with them (the screening call; the update
// call, 1.125.0): on the left, kept in view as the call's notes scroll.
import { CvPane, useCandidateCv } from "./CvPane";
import { ErrorMessage } from "./ErrorMessage";

export function CallCv({ candidateId, canSeeCv }: { candidateId: string; canSeeCv: boolean }) {
  const { docs, list, selected, setPicked, doc } = useCandidateCv(candidateId, canSeeCv);
  return (
    <div className="screening-cv">
      {!canSeeCv ? <p className="muted">Your role may not see CVs.</p>
        : docs.error ? <ErrorMessage error={docs.error} />
        : !docs.data ? <p className="muted">Loading…</p>
        : list.length === 0 ? <p className="panel muted">No CV yet.</p>
        : <CvPane docs={list} doc={doc.data} selected={selected} onSelect={setPicked} />}
    </div>
  );
}
