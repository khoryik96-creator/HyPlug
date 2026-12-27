// What can be done with the candidates chosen: email each, put them in a
// folder or on a job, format their CVs. A dark bar over the table; under the
// list beside the CVs the same with an icon on each button.
import { type ReactNode, useEffect, useRef } from "react";

import { BriefcaseIcon, CloseIcon, MailManyIcon, MoveFolderIcon, SparkIcon } from "../../components/ActionIcons";
import { AddManyToJob } from "../../components/AddManyToJob";
import { BATCH_MAX } from "../../components/BatchFormat";
import type { FolderView } from "../../components/folders/FolderView";
import { PickBar } from "../../components/SeparateEmail";
import type { usePicked } from "../../components/usePicked";
import { personOf } from "./people";
import type { CandidateSearch } from "./useCandidateSearch";

/** What a button of the bar opens at the top of the page: brought into view, as the bar may be far down a long list. */
export function BroughtIntoView({ children }: { children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current, at = el?.getBoundingClientRect().top ?? 0;
    if (el && (at < 120 || at > window.innerHeight / 2) && typeof el.scrollIntoView === "function") el.scrollIntoView();
  }, []);
  return <div ref={top} className="chosen-form">{children}</div>;
}

/** At most this many are emailed at a time. */
const EMAIL_MAX = 50;

export function ChosenBar({ pick, search, folders, beside, canAddToJob, onEmail, onFormat }: {
  pick: ReturnType<typeof usePicked>;
  search: CandidateSearch;
  folders: FolderView;
  /** In the narrow column beside the CVs. */
  beside: boolean;
  canAddToJob: boolean;
  /** Left out where the person may not. */
  onEmail?: () => void;
  onFormat?: () => void;
}) {
  const count = pick.picked.size, ids = [...pick.ids];
  const { hits, hasMore } = search;
  const allShown = hits.length > 0 && hits.every((h) => pick.ids.has(h.candidate.id));
  const chooseAll = () => { pick.pick(hits.map((h) => personOf(h.candidate)), true); };
  const tooMany = onFormat && count > BATCH_MAX && `At most ${String(BATCH_MAX)} CVs at a time.`;
  const how = "Format their CVs CV Studio's way, with the same options";
  if (!beside) {
    return (
      <PickBar count={count} onEmail={onEmail} onClear={pick.clear} shown={{ count: hits.length, more: hasMore, all: allShown, onAll: chooseAll }}>
        {folders.actions(ids)}
        {canAddToJob && <AddManyToJob ids={ids} />}
        {onFormat && <button type="button" disabled={count > BATCH_MAX} title={how} onClick={onFormat}>Format CVs</button>}
        {tooMany && <span className="pick-warning small">{tooMany}</span>}
      </PickBar>
    );
  }
  if (count === 0) return null;
  return (
    <div className="cvs-chosen" role="group" aria-label="What to do with those chosen">
      <div className="cvs-chosen-top">
        <strong role="status">{count} chosen</strong>
        {!allShown && hits.length > 0 && <button type="button" className="cvs-all" onClick={chooseAll}>Select all {hits.length}{hasMore ? " shown" : ""}</button>}
        <button type="button" className="cvs-clear" aria-label="Choose nobody" title="Choose nobody" onClick={pick.clear}><CloseIcon /></button>
      </div>
      <div className="cvs-dos">
        {onEmail && <button type="button" className="cvs-do" disabled={count > EMAIL_MAX} title="Email each of them separately" onClick={onEmail}><MailManyIcon />Email each</button>}
        {canAddToJob && <AddManyToJob ids={ids} look={{ className: "cvs-do", label: <><BriefcaseIcon />Add to job</> }} />}
        {folders.actions(ids, { className: "cvs-do", add: <><MoveFolderIcon />To a folder</>, take: <><CloseIcon />Out of it</> })}
        {onFormat && <button type="button" className="cvs-do" disabled={count > BATCH_MAX} title={how} onClick={onFormat}><SparkIcon />Format CVs</button>}
        {onEmail && count > EMAIL_MAX && <span className="cvs-do-says">At most {EMAIL_MAX} at a time to email.</span>}
        {tooMany && <span className="cvs-do-says">{tooMany}</span>}
      </div>
    </div>
  );
}
