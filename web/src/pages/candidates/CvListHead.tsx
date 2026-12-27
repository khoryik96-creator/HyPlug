// The top of the list beside the CVs: the page's name with its two looks and
// Add CVs, the search with its filters, its views, and where it looks (a
// folder, by meaning), with the rest behind "⋯".
import type { ReactNode } from "react";

import { DictateButton } from "../../components/dictation/Dictate";
import type { ExportFormat } from "../../components/ExportButton";
import type { FolderView } from "../../components/folders/FolderView";
import { AddCvs } from "../../components/list/AddCvs";
import { BesideHead } from "../../components/list/beside/BesideHead";
import type { ListViews } from "../../components/list/views/useListViews";
import { BooleanSearchBox } from "../../components/search/BooleanSearchBox";
import { FiltersPill } from "../../components/search/ListFilters";
import { MeaningSwitch } from "../../components/search/MeaningSearch";
import type { CandidateSearch } from "./useCandidateSearch";

export function CvListHead({ search, folders, views, looks, filters, rulesHint, onAdd, skipped, canSpeak, canMerge, canAiSearch, onExport, children }: {
  search: CandidateSearch;
  folders: FolderView;
  /** The list's views, ready-made and saved. */
  views: ListViews;
  /** The switch between the page's two looks. */
  looks: ReactNode;
  /** The Filters panel. */
  filters: { open: boolean; flip: () => void };
  /** The id of what says how a search by meaning reads rules. */
  rulesHint: string | undefined;
  /** CVs to add candidates from; left out for who may not. */
  onAdd?: (files: File[]) => void;
  /** Files given that are no CVs. */
  skipped: string[];
  canSpeak: boolean; canMerge: boolean; canAiSearch: boolean;
  /** Left out for who may not. */
  onExport?: (format: ExportFormat) => Promise<void>;
  /** The filters on, and how the search went. */
  children: ReactNode;
}) {
  const { byMeaning, setByMeaning } = search;
  return (
    <BesideHead title="Candidates" looks={looks} add={onAdd && <AddCvs onAdd={onAdd} className="cvs-add" iconOnly />}
      says={skipped.length > 0 && <p className="warning small" role="alert">Not a CV file: {skipped.join(", ")}</p>}
      search={<>
        <BooleanSearchBox value={search.q} onChange={search.setQ} byMeaning={byMeaning} describedBy={rulesHint}
          placeholder={byMeaning ? undefined : "Name, skill or word in the CV"} label={byMeaning ? "Search candidates by meaning" : "Search candidates"}>
          {/* What is said is a description of who is needed: looked for by its meaning. */}
          {canSpeak && <DictateButton what="who you need" onText={(text) => { if (!byMeaning) setByMeaning(true); search.said(text); }} />}
        </BooleanSearchBox>
        <FiltersPill on={search.chips.length} open={filters.open} onClick={filters.flip} />
      </>}
      views={views} folders={folders} all="All candidates" where={<MeaningSwitch on={byMeaning} onChange={setByMeaning} />}
      more={[
        ...(canAiSearch ? [{ label: "✦ AI search", href: "#/candidates/ai-search" }] : []),
        ...(canMerge ? [{ label: "Possible duplicates", href: "#/candidates/duplicates" }] : []),
      ]}
      moreSays={canAiSearch ? "AI search and more" : undefined} onExport={onExport}>
      {children}
    </BesideHead>
  );
}
