import { useCallback, useId, useState } from "react";

import type { Permission } from "../api/client";
import { downloadExport } from "../api/files";
import { BatchFormat } from "../components/BatchFormat";
import { ViewIcon } from "../components/ActionIcons";
import { CandidateByHandAddress } from "../components/byhand/CandidateByHandAddress";
import { candidateCalls } from "../components/CallMenu";
import { ColumnPicker, useCandidateColumns } from "../components/candidateColumns";
import { CvImports } from "../components/CvImports";
import { DictateButton } from "../components/dictation/Dictate";
import { CV_TYPES } from "../components/DropZone";
import { ExportButton, type ExportFormat } from "../components/ExportButton";
import { FoldersButton, useFolderView, WithFolders } from "../components/folders/FolderView";
import { FromJobAdder } from "../components/jobadder/FromJobAdder";
import { AddCvs } from "../components/list/AddCvs";
import { BroughtIntoView } from "../components/list/BroughtIntoView";
import { RowAct } from "../components/list/Cells";
import { ListFoot, ListHead } from "../components/list/ListHead";
import { useReach } from "../components/list/useReach";
import { useCandidateViews } from "../components/list/views/listViews";
import { ViewChips } from "../components/list/views/ViewChips";
import { usePageDrop } from "../components/PageDrop";
import { AdvancedSearch } from "../components/search/AdvancedSearch";
import { BooleanSearchBox, ListSearchError } from "../components/search/BooleanSearchBox";
import { FilterChips, FiltersPill } from "../components/search/ListFilters";
import { MeaningBanner, MeaningRulesHint, MeaningSwitch } from "../components/search/MeaningSearch";
import { OpenAsSwitch, useOpenAs } from "../components/search/OpenAs";
import { type Person, SeparateEmail } from "../components/SeparateEmail";
import { useCan } from "../components/useCan";
import { usePicked } from "../components/usePicked";
import { CandidateTable } from "./candidates/CandidateTable";
import { ChosenBar } from "./candidates/ChosenBar";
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
  const cols = useCandidateColumns(canSeeSalary);
  const pick = usePicked();
  const folders = useFolderView("candidate", canFolders, meId, pick.clear);
  const [openAs, setOpenAs] = useOpenAs();
  const inCvs = openAs === "resume";
  const search = useCandidateSearch({ canSeeSalary, meId, folders, cols, inCvs });
  const { byMeaning, setByMeaning, meaningText, plainQ, folder } = search;
  const views = useCandidateViews({ shown: search.shown, show: search.show, folders, listed: search.found });
  const [formatting, setFormatting] = useState(false);
  const canPick = canEmail || canFolders || canFormat || canAddToJob; // rows are chosen to email, to put in a folder or a job, or to format
  const [writing, setWriting] = useState<{ to: Person[]; chosen: boolean } | null>(null); // the email being written: to those chosen, or to one from their row
  const reach = useReach("candidate", { onEmail: canEmail ? (to) => { setWriting({ to: [to], chosen: false }); } : undefined, writing: writing !== null });
  const [first, setFirst] = useState<Hit | null>(null); // whose CV was asked for from their row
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
  const looks = <OpenAsSwitch value={openAs} onChange={(v) => { setFirst(null); setOpenAs(v); }} />;
  const readCv = (hit: Hit) => { setFirst(hit); setOpenAs("resume"); window.scrollTo({ top: 0 }); };
  const chosenBar = canPick && !writing && pick.picked.size > 0
    ? <ChosenBar pick={pick} search={search} folders={folders} beside={inCvs} canAddToJob={canAddToJob}
      onEmail={canEmail ? () => { setWriting({ to: pick.people, chosen: true }); } : undefined} onFormat={canFormat ? () => { setFormatting(true); } : undefined} />
    : null;
  const howItWent = (
    <>
      {rulesHint && <MeaningRulesHint id={rulesHint} />}
      {meaningText && <MeaningBanner outcome={search.meaning} text={meaningText} tooLong={search.tooLong} onWords={() => { setByMeaning(false); }} onAgain={search.again} />}
      {!panel && !views.said && <FilterChips chips={search.chips} onClearAll={search.clearAll} />}
      <ListSearchError error={search.error ?? cols.save.error} />
    </>
  );
  const fromJobAdder = plainQ.trim() && !folder ? <FromJobAdder q={plainQ} /> : null;

  return (
    <main className={`candidates-page wide${inCvs ? " in-cvs" : " list-look"}`} {...drop.props}>
      {drop.overlay}
      <CandidateByHandAddress />
      {canImport && dropped && (
        <div className="dropped-cvs">
          <CvImports key={dropped.at} foldedHistory initialFiles={dropped.files} initialSource="" moreFiles={moreCvs} />
          <button type="button" className="link small" onClick={() => { setDropped(null); setMoreCvs(undefined); }}>Close</button>
        </div>
      )}
      {!inCvs && (
        <>
          <ListHead title="Candidates" count={search.found ? views.total ?? search.hits.length : undefined} more={views.total === undefined && search.hasMore} what={["person", "people"]}>
            <BooleanSearchBox value={search.q} onChange={search.setQ} byMeaning={byMeaning} describedBy={rulesHint} placeholder={byMeaning ? undefined : "Name, title, company, email or phone"} label={byMeaning ? "Search candidates by meaning" : "Search candidates"}>
              {byMeaning && canSpeak && <DictateButton what="who you need" onText={search.said} />}
              <MeaningSwitch on={byMeaning} onChange={setByMeaning} />
            </BooleanSearchBox>
            <FiltersPill wide on={search.chips.length} open={panel} onClick={filters.flip} />
            {canImport && !dropped && <AddCvs onAdd={drop.take} className="add-btn" />}
          </ListHead>
          {drop.skipped.length > 0 && <p className="warning small" role="alert">Not a CV file: {drop.skipped.join(", ")}</p>}
        </>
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
      {writing && <BroughtIntoView><SeparateEmail people={writing.to} onClose={() => { setWriting(null); if (writing.chosen) pick.clear(); }} /></BroughtIntoView>}
      {reach.dialog}
      {(inCvs || drafts.size > 0 || held !== null) && (
        <CvBrowser search={search} permissions={permissions} canAddToJob={canAddToJob} shown={inCvs} first={first} after={fromJobAdder}
          chosen={pick.ids} onChoose={canPick ? (hit, on) => { pick.pick([personOf(hit.candidate)], on); } : undefined} chosenBar={chosenBar}
          seen={seen} onSeen={markSeen} drafts={drafts} onDraft={markDraft} held={held} onHeld={setHeld}
          head={inCvs && (
            <CvListHead search={search} folders={folders} views={views} looks={looks} filters={filters} rulesHint={rulesHint} onAdd={canImport ? drop.take : undefined} skipped={drop.skipped}
              canSpeak={canSpeak} canMerge={canMerge} canAiSearch={canAiSearch} onExport={canExport ? exportAs : undefined}>
              {howItWent}
              <SearchStatus search={search} beside />
            </CvListHead>
          )} />
      )}
      {!inCvs && (
        <>
          {howItWent}
          <WithFolders view={folders} above={<ViewChips views={views} tools={<>
            {canAiSearch && <a className="dupes-link" href="#/candidates/ai-search">✦ AI search</a>}
            {canMerge && <a className="dupes-link" href="#/candidates/duplicates">Possible duplicates</a>}
            <FoldersButton view={folders} />
            <ColumnPicker columns={cols.columns} chosen={cols.chosen} onSave={(c) => { cols.save.mutate(c); }} />
            {canExport && <ExportButton icon what="candidates" run={exportAs} />}
            {looks}
          </>} />}>
            <div className="list-meta"><SearchStatus search={search} /></div>
            <CandidateTable search={search} cols={cols} folders={folders} pick={pick} canPick={canPick} canSeeSalary={canSeeSalary} acts={(hit) => {
              const c = hit.candidate;
              return <>
                <RowAct label={`Read ${c.fullName}'s CV`} icon={<ViewIcon />} onClick={() => { readCv(hit); }} />
                {reach.ways({ id: c.id, name: c.fullName, email: c.email, calls: candidateCalls(c, permissions) })}
              </>;
            }} />
            <ListFoot shown={search.hits.length} more={search.hasMore} loading={search.loadingMore} onMore={search.nextOf} />
            {chosenBar && <div className="pick-float">{chosenBar}</div>}
            {fromJobAdder}
          </WithFolders>
        </>
      )}
    </main>
  );
}
