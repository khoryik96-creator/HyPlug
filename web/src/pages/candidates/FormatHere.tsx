// Where a candidate has no formatted CV yet: said, and made on the spot (as on
// their profile, CV and files). One being made shows how far it is.
import { useState } from "react";

import type { Permission, Schemas } from "../../api/client";
import { FormatCv } from "../../components/FormatCv";
import { StudioProgress, useStudioRun } from "../../components/StudioProgress";

export function FormatHere({ candidate: c, permissions, have = false }: {
  candidate: Schemas["CandidateSummary"]; permissions: Permission[];
  /** They have one already: only one being made is told of. */
  have?: boolean;
}) {
  const canFormat = permissions.includes("cvformats:create");
  const [open, setOpen] = useState(false);
  const run = useStudioRun(c.id, canFormat);
  const progress = canFormat && <StudioProgress run={run} />;
  if (have) return progress ? <div className="cvs-progress">{progress}</div> : null;
  return (
    <div className="cvs-says">
      {!open && <p><strong>No formatted CV of {c.fullName} yet.</strong></p>}
      {canFormat && !open && !run.running && <button type="button" className="primary" onClick={() => { setOpen(true); }}>Format their CV</button>}
      {open && <FormatCv candidateId={c.id} permissions={permissions} onDone={() => { setOpen(false); }} />}
      {progress}
    </div>
  );
}
