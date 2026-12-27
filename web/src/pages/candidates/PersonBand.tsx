// Whose CV is read, in their status's colour as on their profile: who they
// are, how long they have been looking, and what is done most: WhatsApp them,
// call them, put them on a job, open their profile.
import { useCallback, useState } from "react";

import type { Permission, Schemas } from "../../api/client";
import { BriefcaseIcon, PhoneIcon } from "../../components/ActionIcons";
import { JobMenu, useClickAway } from "../../components/AddManyToJob";
import { useAddToJob } from "../../components/addToJob";
import { CallMenu, candidateCalls } from "../../components/CallMenu";
import { initials } from "../../components/candidateColumns";
import { statusFor, statusLook } from "../../components/candidateLook";
import { ErrorMessage } from "../../components/ErrorMessage";
import { Chevron } from "../../components/list/beside/Chevron";
import { MatchLine } from "../../components/search/MatchLine";
import type { Picked } from "../../components/SearchPicker";
import { WhatsAppButton } from "../../components/WhatsApp";
import type { Hit } from "./useCandidateSearch";

type Summary = Schemas["CandidateSummary"];

export function PersonBand({ hit, permissions, canAddToJob, marks, showLevel }: {
  hit: Hit; permissions: readonly Permission[]; canAddToJob: boolean;
  /** The words marked in their CV: marked on their profile too. */
  marks: string;
  showLevel: boolean;
}) {
  const c = hit.candidate;
  const look = statusLook(c.availability);
  return (
    <header className="cvs-band" style={{ background: look.bg }}>
      <span className="cvs-disc" style={{ boxShadow: `inset 0 0 0 3px ${look.edge}` }} aria-hidden="true">{initials(c.fullName)}</span>
      <div className="cvs-person">
        <div className="cvs-person-top">
          <h3>{c.fullName}</h3>
          <span className="cvs-status" style={{ color: look.ink }}><i style={{ background: look.edge }} aria-hidden="true" />{statusFor(c.availability, c.availabilitySince)}</span>
        </div>
        <div className="cvs-person-job">{[c.currentTitle, c.currentCompany].filter(Boolean).join(" at ") || "No job on their profile"}</div>
      </div>
      <div className="cvs-acts">
        <WhatsAppButton className="cvs-act primary" subject={{ kind: "candidate", id: c.id, name: c.fullName }} hasNumber={!!(c.phone ?? c.altPhone)} />
        <CallMenu {...candidateCalls(c, permissions)} className="cvs-act" label={<><PhoneIcon />Call</>} />
        {canAddToJob && <AddToJob c={c} />}
        <a className="cvs-act" href={`#/candidates/${c.id}${marks ? `?hl=${encodeURIComponent(marks)}` : ""}`}>Profile<Chevron /></a>
      </div>
      {(hit.why ?? hit.fit) && <div className="cvs-why"><MatchLine hit={hit} showLevel={showLevel} /></div>}
    </header>
  );
}

function AddToJob({ c }: { c: Summary }) {
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<Picked | null>(null);
  const close = useCallback(() => { setOpen(false); }, []);
  const box = useClickAway(open, close);
  const add = useAddToJob(c.id);
  return (
    <div className="cvs-add-to-job" ref={box}>
      <button type="button" className="cvs-act" aria-haspopup="true" aria-expanded={open} disabled={add.isPending} onClick={() => { setOpen(!open); add.reset(); }}>
        <BriefcaseIcon />{add.isPending ? "Adding…" : "Add to job"}
      </button>
      {open && <JobMenu label={`Open jobs to add ${c.fullName} to`} onClose={close} onPick={(picked) => { setOpen(false); setJob(picked); add.mutate(picked.id); }} />}
      {job && add.isSuccess && <span className="cvs-added" role="status">✓ Added to <a href={`#/jobs/${job.id}`}>{job.name}</a></span>}
      <ErrorMessage error={add.error} />
    </div>
  );
}
