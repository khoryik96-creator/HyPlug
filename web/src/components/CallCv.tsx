// The candidate's CV beside a call with them (the screening call; the update
// call, 1.125.0): on the left, kept in view as the call's notes scroll. A
// second tab there has the description of a job (1.255.0), for roles that see
// jobs. Each tab stays loaded once opened: the CV, the description and where
// you had scrolled to in them are as you left them.
import { type CSSProperties, useId, useState } from "react";

import type { Permission } from "../api/client";
import { CallJobDescription } from "./CallJobDescription";
import { CvPane, useCandidateCv } from "./CvPane";
import { ErrorMessage } from "./ErrorMessage";
import { SectionTabs } from "./SectionTabs";
import { useUnderBars } from "./useUnderBars";

export function CallCv({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const [tab, setTab] = useState<"cv" | "job">("cv");
  const name = useId(); // another call page may be kept behind this one, with tabs of its own
  const bars = useUnderBars();
  const cv = <Cv candidateId={candidateId} canSeeCv={permissions.includes("documents:read")} />;
  if (!permissions.includes("jobs:read")) return <div className="screening-cv">{cv}</div>;
  return (
    <div className="screening-cv call-tabs" style={bars === null ? undefined : { "--under-bars": `${String(bars)}px` } as CSSProperties}>
      <SectionTabs name={name} label="Beside the call" active={tab} onChange={setTab} sections={[
        { id: "cv", label: "CV", content: cv },
        { id: "job", label: "Job description", content: <CallJobDescription candidateId={candidateId} permissions={permissions} /> },
      ]} />
    </div>
  );
}

function Cv({ candidateId, canSeeCv }: { candidateId: string; canSeeCv: boolean }) {
  const { docs, list, selected, setPicked, doc } = useCandidateCv(candidateId, canSeeCv);
  return !canSeeCv ? <p className="muted">Your role may not see CVs.</p>
    : !docs.data ? (docs.error ? <ErrorMessage error={docs.error} /> : <p className="muted">Loading…</p>) // one read already stays when a later read fails
    : list.length === 0 ? <p className="panel muted">No CV yet.</p>
    : <CvPane docs={list} doc={doc.data} selected={selected} onSelect={setPicked} />;
}
