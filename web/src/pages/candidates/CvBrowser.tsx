// The Candidates page as CVs: the people found on the left, on the right the
// CV of the one open, with what is known of them beside it (Beside.tsx).
import { type ReactNode, useState } from "react";

import type { Permission } from "../../api/client";
import { Beside, type Words } from "../../components/list/beside/Beside";
import type { Kept } from "../../components/list/beside/kept";
import type { SideTab } from "../../components/list/beside/SideTabs";
import { CvDesk } from "./CvDesk";
import { PeopleList } from "./PeopleList";
import { PersonBand } from "./PersonBand";
import { SidePanel } from "./SidePanel";
import type { CandidateSearch, Hit } from "./useCandidateSearch";
import { useDetails } from "./useDetails";
import "./cv-desk.css";

const WORDS: Words = {
  go: "Go through the CVs", open: (name) => `Resume of ${name}`, nothingOpen: "Resume",
  nobody: "Nobody", looking: "Looking for them…", none: "No CV to show: nobody is in the list.",
};
const of = (hit: Hit) => ({ id: hit.candidate.id, name: hit.candidate.fullName });

export function CvBrowser({ search, kept, permissions, canAddToJob, head, chosenBar, after, chosen, onChoose, shown }: {
  search: CandidateSearch;
  kept: Kept<Hit>;
  permissions: Permission[];
  canAddToJob: boolean;
  /** Over the list: the search and its filters. */
  head: ReactNode;
  /** What can be done with those chosen: in the place of Previous and Next. */
  chosenBar: ReactNode;
  /** Under the list. */
  after: ReactNode;
  chosen: ReadonlySet<string>;
  /** Choosing someone; left out for who may do nothing with those chosen. */
  onChoose?: (hit: Hit, on: boolean) => void;
  /** The CVs are the look chosen; else this is only kept for what is typed and not saved. */
  shown: boolean;
}) {
  const [tab, setTab] = useState<SideTab>("details");
  const [details, flipDetails] = useDetails();
  return (
    <Beside kind="candidate" of={of} kept={kept} words={WORDS} permissions={permissions} head={head} chosenBar={chosenBar} after={after} shown={shown}
      found={{ key: search.key, items: search.hits, waiting: search.waiting, failed: search.error !== null, hasMore: search.hasMore, loadingMore: search.loadingMore, nextOf: search.nextOf }}
      list={({ items, ...rest }) => <PeopleList {...rest} hits={items} seen={kept.seen} drafts={kept.drafts} chosen={chosen} onChoose={onChoose} />}
      card={(hit, { following, mayClose }) => (
        <>
          <PersonBand key={hit.candidate.id} hit={hit} permissions={permissions} canAddToJob={canAddToJob} marks={search.marks} showLevel={search.showLevel} />
          <CvDesk candidate={hit.candidate} marks={search.marks} permissions={permissions} following={following?.candidate.id} details={details} onDetails={flipDetails} mayClose={mayClose} />
        </>
      )}
      sideShown={details} side={(hit, { mayClose }) => <SidePanel candidate={hit.candidate} permissions={permissions} tab={tab} onTab={setTab} mayClose={mayClose} />} />
  );
}
