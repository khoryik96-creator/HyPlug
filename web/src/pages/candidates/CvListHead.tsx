// The top of the list beside the CVs: the page's name with its two looks and
// Add CVs, the search with its filters, and where it looks (a folder, by
// meaning), with the rest behind "⋯".
import { type ReactNode, useState } from "react";

import { MoreIcon, UploadIcon } from "../../components/ActionIcons";
import { DictateButton } from "../../components/dictation/Dictate";
import { CV_TYPES } from "../../components/DropZone";
import { ErrorMessage } from "../../components/ErrorMessage";
import { type ExportFormat, useExport } from "../../components/ExportButton";
import type { FolderView } from "../../components/folders/FolderView";
import { Menu } from "../../components/Menu";
import { BooleanSearchBox } from "../../components/search/BooleanSearchBox";
import { FiltersPill } from "../../components/search/ListFilters";
import { MeaningSwitch } from "../../components/search/MeaningSearch";
import type { CandidateSearch } from "./useCandidateSearch";

export function CvListHead({ search, folders, views, filters, rulesHint, onAdd, skipped, canSpeak, canMerge, canAiSearch, onExport, children }: {
  search: CandidateSearch;
  folders: FolderView;
  /** The switch between the page's two looks. */
  views: ReactNode;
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
    <div className="cvs-head">
      <div className="cvs-title">
        <h2>Candidates</h2>
        {views}
        {onAdd && <AddCvs onAdd={onAdd} />}
      </div>
      {skipped.length > 0 && <p className="warning small" role="alert">Not a CV file: {skipped.join(", ")}</p>}
      <div className="cvs-search">
        <BooleanSearchBox value={search.q} onChange={search.setQ} byMeaning={byMeaning} describedBy={rulesHint}
          placeholder={byMeaning ? undefined : "Name, skill or word in the CV"} label={byMeaning ? "Search candidates by meaning" : "Search candidates"}>
          {/* What is said is a description of who is needed: looked for by its meaning. */}
          {canSpeak && <DictateButton what="who you need" onText={(text) => { if (!byMeaning) setByMeaning(true); search.said(text); }} />}
        </BooleanSearchBox>
        <FiltersPill on={search.chips.length} open={filters.open} onClick={filters.flip} />
      </div>
      <div className="cvs-where">
        {folders.on && (folders.list?.length ?? 0) > 0 && (
          <select aria-label="Folder" className={folders.filter ? "on" : undefined} value={folders.filter ?? ""} onChange={(e) => { folders.open(e.target.value || null); }}>
            <option value="">All candidates</option>
            {folders.list?.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.itemCount})</option>)}
          </select>
        )}
        <MeaningSwitch on={byMeaning} onChange={setByMeaning} />
        {(canMerge || canAiSearch || onExport) && <More canMerge={canMerge} canAiSearch={canAiSearch} onExport={onExport} />}
      </div>
      {children}
    </div>
  );
}

/** Files chosen by hand (they can also be dropped anywhere on the page). */
function AddCvs({ onAdd }: { onAdd: (files: File[]) => void }) {
  const [picker, setPicker] = useState(0); // a new input after each pick, so the same file can be picked again
  return (
    <label className="cvs-add" title="Add candidates from their CVs: press to choose the files, or drop them anywhere on this page">
      <UploadIcon /><span className="visually-hidden">Add CVs</span>
      <input key={picker} type="file" accept={CV_TYPES} multiple className="visually-hidden" onChange={(e) => { onAdd([...(e.target.files ?? [])]); setPicker((n) => n + 1); }} />
    </label>
  );
}

function More({ canMerge, canAiSearch, onExport }: { canMerge: boolean; canAiSearch: boolean; onExport?: (format: ExportFormat) => Promise<void> }) {
  const { go, busy, error } = useExport((format) => onExport?.(format) ?? Promise.resolve());
  return (
    <>
      <Menu className="cvs-dots" ariaLabel={canAiSearch ? "AI search and more" : "More for this list"} label={<MoreIcon />}>
        {(close) => (
          <>
            {canAiSearch && <a href="#/candidates/ai-search" onClick={close}>✦ AI search</a>}
            {canMerge && <a href="#/candidates/duplicates" onClick={close}>Possible duplicates</a>}
            {onExport && <>
              <button type="button" disabled={busy} onClick={() => { close(); go("xlsx"); }}>Export to Excel</button>
              <button type="button" disabled={busy} onClick={() => { close(); go("csv"); }}>Export to CSV</button>
            </>}
          </>
        )}
      </Menu>
      {busy && <span className="muted small" role="status">Exporting…</span>}
      {error !== null && <ErrorMessage error={error} />}
    </>
  );
}
