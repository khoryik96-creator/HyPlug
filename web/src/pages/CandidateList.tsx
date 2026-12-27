import { useCallback, useId, useState } from "react";

import type { Permission } from "../api/client";
import { downloadExport } from "../api/files";
import { BatchFormat } from "../components/BatchFormat";
import { CandidateByHandAddress } from "../components/byhand/CandidateByHandAddress";
import { ColumnPicker, useCandidateColumns } from "../components/candidateColumns";
import { CvImports } from "../components/CvImports";
import { DictateButton } from "../components/dictation/Dictate";
import { CV_TYPES } from "../components/DropZone";
import { ExportButton, type ExportFormat } from "../components/ExportButton";
import { useFolderView, WithFolders } from "../components/folders/FolderView";
import { FromJobAdder } from "../components/jobadder/FromJobAdder";
import { DropHint, usePageDrop } from "../components/PageDrop";
import { AdvancedSearch } from "../components/search/AdvancedSearch";
import { BooleanSearchBox, ListSearchError } from "../components/search/BooleanSearchBox";
import { FilterChips, FiltersPill } from "../components/search/ListFilters";
import { MeaningBanner, MeaningRulesHint, MeaningSwitch } from "../components/search/MeaningSearch";
import { OpenAsSwitch, useOpenAs } from "../components/search/OpenAs";
import { SeparateEmail } from "../components/SeparateEmail";
import { useCan } from "../components/useCan";
import { usePicked } from "../components/usePicked";
import { CandidateTable } from "./candidates/CandidateTable";
import { BroughtIntoView, ChosenBar } from "./candidates/ChosenBar";
import { CvBrowser } from "./candidates/CvBrowser";
import { CvListHead } from "./candidates/CvListHead";
import type { Drafts } from "./candidates/NoteBoxes";
import { personOf } from "./candidates/people";
import { SearchStatus } from "./candidates/SearchStatus";
import { type Hit, useCandidateSearch } from "./candidates/useCandidateSearch";

/** Search and add candidates: as a table, or their CVs read beside the list. */
export function CandidateList({ canSeeSalary = false, canAiSearch = false, canEmail = false, canAddToJob = false, canFolders = false, canImport = false, canExport = false, canFormat = false, meId = "", permissions = [] }: {
  canSeeSalary?: boolean; canAiSearch?: boolean; canEmail?: boolean; canAddToJob?: boolean; canFolders?: boolean;
  /** May add candidates from CVs (the drop box). */
  canImport?: boolean;
  canExport?: boolean; meId?: string;
  /** May format CVs CV Studio's way (several at once from the chosen rows). */
  canFormat?: boolean;
  /** For what is shown beside a CV. */
  permissions?: Permission[];
}) {
  // Who you need, said instead of typed (Whisper, 1.165.0): a search by meaning reads plain speech.
  const canSpeak = useCan("dictations:create");
  const canMerge = useCan("candidates:merge"); // Possible duplicates (1.192.0)
  const [panel, setPanel] = useState(false);
  const [dropped, setDropped] = useState<{ files: File[]; at: number } | null>(null); // CVs dropped on the page
  // While an import is open, CVs dropped anywhere on the page join it (never
  // replacing it, nor letting the browser open the file).
  const [moreCvs, setMoreCvs] = useState<{ files: File[]; at: number }>();
  const drop = usePageDrop(CV_TYPES, (files) => {
    if (dropped) setMoreCvs({ files, at: Date.now() });
    else setDropped({ files, at: Date.now() });
  }, canImport);
  const cols = useCandidateColumns();
  const pick = usePicked();
  const folders = useFolderView("candidate", canFolders, meId, pick.clear);
  const [openAs, setOpenAs] = useOpenAs();
  const inCvs = openAs === "resume";
  const search = useCandidateSearch({ canSeeSalary, meId, folders, cols, inCvs });
  const { byMeaning, setByMeaning, meaningText, plainQ, folder } = search;
  const [formatting, setFormatting] = useState(false);
  const canPick = canEmail || canFolders || canFormat || canAddToJob; // rows are chosen to email, to put in a folder or a job, or to format
  const [emailing, setEmailing] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set()); // CVs read, while on this page
  const markSeen = useCallback((id: string) => { setSeen((s) => (s.has(id) ? s : new Set(s).add(id))); }, []);
  const [drafts, setDrafts] = useState<Drafts>(new Map()); // notes typed beside a CV and not saved
  const markDraft = useCallback((id: string, name: string, typed: boolean) => {
    setDrafts((cur) => {
      if (cur.has(id) === typed) return cur;
      const next = new Map(cur);
      if (typed) next.set(id, name); else next.delete(id);
      return next;
    });
  }, []);
  const [held, setHeld] = useState<Hit | null>(null); // whoever has something else typed beside their CV and not saved
  const rulesId = useId();
  const rulesHint = search.rulesTyped ? rulesId : undefined;
  const filters = { open: panel, flip: () => { setPanel(!panel); } };
  const exportAs = (format: ExportFormat) => downloadExport("/v1/candidates/export", { format, search: search.searchBody() });
  const views = <OpenAsSwitch value={openAs} onChange={setOpenAs} />;
  const chosenBar = canPick && !emailing && pick.picked.size > 0
    ? <ChosenBar pick={pick} search={search} folders={folders} beside={inCvs} canAddToJob={canAddToJob}
      onEmail={canEmail ? () => { setEmailing(true); } : undefined} onFormat={canFormat ? () => { setFormatting(true); } : undefined} />
    : null;
  const howItWent = (
    <>
      {rulesHint && <MeaningRulesHint id={rulesHint} />}
      {meaningText && <MeaningBanner outcome={search.meaning} text={meaningText} tooLong={search.tooLong} onWords={() => { setByMeaning(false); }} onAgain={search.again} />}
      {!panel && <FilterChips chips={search.chips} onClearAll={search.clearAll} />}
      <ListSearchError error={search.error ?? cols.save.error} />
    </>
  );
  const fromJobAdder = plainQ.trim() && !folder ? <FromJobAdder q={plainQ} /> : null;

  return (
    <main className={`candidates-page wide${inCvs ? " in-cvs" : ""}`} {...drop.props}>
      {drop.overlay}
      {!inCvs && <h2 className="visually-hidden">Candidates</h2>}
      <CandidateByHandAddress />
      {canImport && dropped && (
        <div className="dropped-cvs">
          <CvImports key={dropped.at} foldedHistory initialFiles={dropped.files} initialSource="" moreFiles={moreCvs} />
          <button type="button" className="link small" onClick={() => { setDropped(null); setMoreCvs(undefined); }}>Close</button>
        </div>
      )}
      {!inCvs && (
        <div className="list-top">
          <BooleanSearchBox value={search.q} onChange={search.setQ} byMeaning={byMeaning} describedBy={rulesHint} label={byMeaning ? "Search candidates by meaning" : "Search candidates"}>
            <MeaningSwitch on={byMeaning} onChange={setByMeaning} />
            {byMeaning && canSpeak && <DictateButton what="who you need" onText={search.said} />}
            <FiltersPill on={search.chips.length} open={panel} onClick={filters.flip} />
            {canAiSearch && <a className="search-pill" href="#/candidates/ai-search">✦ AI</a>}
          </BooleanSearchBox>
          {canImport && !dropped && <DropHint accept={CV_TYPES} label="Drop CVs anywhere to upload" onPick={drop.take} skipped={drop.skipped} />}
        </div>
      )}
      {panel && <AdvancedSearch value={search.adv} canSeeSalary={canSeeSalary} owners={search.owners} meId={meId}
        onSearch={(s, whose) => { search.apply(s); search.setOwners(whose); setPanel(false); }} onClose={() => { setPanel(false); }} />}
      {/* At one place in both looks, so that what is written stays when the other is chosen. */}
      {formatting && (
        <BroughtIntoView>
          <BatchFormat people={pick.people.flatMap((p) => (p.candidateId ? [{ candidateId: p.candidateId, name: p.name }] : []))}
            onClose={() => { setFormatting(false); pick.clear(); }} />
        </BroughtIntoView>
      )}
      {emailing && <BroughtIntoView><SeparateEmail people={pick.people} onClose={() => { setEmailing(false); pick.clear(); }} /></BroughtIntoView>}
      {(inCvs || drafts.size > 0 || held !== null) && (
        <CvBrowser search={search} permissions={permissions} canAddToJob={canAddToJob} shown={inCvs} after={fromJobAdder}
          chosen={pick.ids} onChoose={canPick ? (hit, on) => { pick.pick([personOf(hit.candidate)], on); } : undefined} chosenBar={chosenBar}
          seen={seen} onSeen={markSeen} drafts={drafts} onDraft={markDraft} held={held} onHeld={setHeld}
          head={inCvs && (
            <CvListHead search={search} folders={folders} views={views} filters={filters} rulesHint={rulesHint} onAdd={canImport ? drop.take : undefined} skipped={drop.skipped}
              canSpeak={canSpeak} canMerge={canMerge} canAiSearch={canAiSearch} onExport={canExport ? exportAs : undefined}>
              {howItWent}
              <SearchStatus search={search} beside />
            </CvListHead>
          )} />
      )}
      {!inCvs && (
        <>
          {howItWent}
          <WithFolders view={folders} tools={<>
            {canMerge && <a className="dupes-link" href="#/candidates/duplicates">Possible duplicates</a>}
            <ColumnPicker columns={cols.columns} chosen={cols.chosen} onSave={(c) => { cols.save.mutate(c); }} />
            {views}
            {canExport && <ExportButton what="candidates" run={exportAs} />}
          </>}>
            <div className="list-meta"><SearchStatus search={search} />{chosenBar}</div>
            <CandidateTable search={search} cols={cols} folders={folders} pick={pick} canPick={canPick} canSeeSalary={canSeeSalary} />
            {search.hasMore && <button type="button" className="doc-btn" disabled={search.loadingMore} onClick={search.nextOf}>Show more</button>}
            {fromJobAdder}
          </WithFolders>
        </>
      )}
    </main>
  );
}
