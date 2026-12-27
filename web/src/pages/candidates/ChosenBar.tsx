// What can be done with the candidates chosen: email each, put them in a
// folder or on a job, format their CVs. A dark bar at the foot of the table;
// under the list beside the CVs the same with an icon on each button.
import { BriefcaseIcon, MailManyIcon, SparkIcon } from "../../components/ActionIcons";
import { AddManyToJob } from "../../components/AddManyToJob";
import { BATCH_MAX } from "../../components/BatchFormat";
import type { FolderView } from "../../components/folders/FolderView";
import { ChosenBeside } from "../../components/list/beside/ChosenBeside";
import { EMAIL_MAX, FOLDER_LOOK } from "../../components/list/beside/chosen";
import { PickBar } from "../../components/SeparateEmail";
import type { usePicked } from "../../components/usePicked";
import { personOf } from "./people";
import type { CandidateSearch } from "./useCandidateSearch";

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
    <ChosenBeside count={count} onClear={pick.clear} shown={{ count: hits.length, more: hasMore, all: allShown, onAll: chooseAll }}>
      {onEmail && <button type="button" className="cvs-do" disabled={count > EMAIL_MAX} title="Email each of them separately" onClick={onEmail}><MailManyIcon />Email each</button>}
      {canAddToJob && <AddManyToJob ids={ids} look={{ className: "cvs-do", label: <><BriefcaseIcon />Add to job</> }} />}
      {folders.actions(ids, FOLDER_LOOK)}
      {onFormat && <button type="button" className="cvs-do" disabled={count > BATCH_MAX} title={how} onClick={onFormat}><SparkIcon />Format CVs</button>}
      {onEmail && count > EMAIL_MAX && <span className="cvs-do-says">At most {EMAIL_MAX} at a time to email.</span>}
      {tooMany && <span className="cvs-do-says">{tooMany}</span>}
    </ChosenBeside>
  );
}
