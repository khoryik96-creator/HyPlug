// The Candidates page's table: a row a person, with the columns each user
// chose, sorted by their headings, chosen by their tick boxes or by clicking
// the rows, and at each row's end what is done most for one of them.
import { Fragment, type ReactNode, useRef } from "react";

import { COLUMNS, type useCandidateColumns, WaName } from "../../components/candidateColumns";
import { type FolderView, InFolders, useInFolders } from "../../components/folders/FolderView";
import { Chips } from "../../components/LabelInput";
import { ACTS, ActsCell, ActsHead, AllTick, RowTick } from "../../components/list/Cells";
import { useLastContacts } from "../../components/list/useByIds";
import { snippetParts } from "../../components/search/candidateSearch";
import { MatchLine } from "../../components/search/MatchLine";
import { SortHeader } from "../../components/SortHeader";
import { PinnedScroll } from "../../components/StickyScrollbar";
import { useColumnMove } from "../../components/useColumnMove";
import { useColumnWidths } from "../../components/useColumnWidths";
import type { usePicked } from "../../components/usePicked";
import { useRowPicking } from "../../components/useRowPicking";
import { personOf } from "./people";
import type { CandidateSearch, Hit } from "./useCandidateSearch";

export function CandidateTable({ search, cols, folders, pick, canPick, canSeeSalary, acts }: {
  search: CandidateSearch;
  cols: ReturnType<typeof useCandidateColumns>;
  folders: FolderView;
  pick: ReturnType<typeof usePicked>;
  /** Rows are chosen: to email, to put in a folder or a job, or to format. */
  canPick: boolean;
  canSeeSalary: boolean;
  /** What can be done for one of them, at their row's end. */
  acts: (hit: Hit) => ReactNode;
}) {
  const { hits, headed, sortList } = search;
  const ids = hits.map((h) => h.candidate.id);
  const inFolders = useInFolders(folders, ids);
  const look = { ...cols.look, last: useLastContacts("candidate", ids, cols.columns.includes("lastContact")) };
  // Searching by meaning or for a role: why each candidate is where they are, in a column of its own beside the name.
  const matchCol = search.meaningText !== "" || search.bestFor !== "";
  const width = cols.columns.length + (folders.hasFolders ? 3 : 2) + (matchCol ? 1 : 0);
  const tableRef = useRef<HTMLTableElement>(null);
  const widths = useColumnWidths("candidates", ["name", ...(matchCol ? ["match"] : []), ...cols.columns, ...(folders.hasFolders ? ["folders"] : []), ACTS], tableRef);
  // The columns after the name move by dragging their headings; the order is kept with the choice of columns.
  const moveColumn = useColumnMove(tableRef, cols.columns, (next) => { cols.save.mutate(next); });
  // The tick box or a click on the row chooses the candidate (the name still opens them).
  // Shift+click, Ctrl/⌘+click, Ctrl/⌘+A, Esc, ↑↓ (components/useRowPicking.ts).
  const picking = useRowPicking({
    ids, chosen: pick.ids, enabled: canPick, clear: pick.clear,
    set: (some, on) => { pick.pick(hits.filter((h) => some.includes(h.candidate.id)).map((h) => personOf(h.candidate)), on); },
  });
  const rowProps = (c: Hit["candidate"], snippet: unknown) => {
    if (!canPick) return { className: snippet ? "has-snippet" : undefined };
    const row = picking.rowProps(c.id);
    return { ...row, className: `${row.className ?? ""}${snippet ? " has-snippet" : ""}` };
  };
  return (
    <>
      {widths.set && (
        <div className="widths-reset"><button type="button" className="link small" onClick={widths.reset}>Reset column widths</button></div>
      )}
      <PinnedScroll>
        <table ref={tableRef} {...picking.tableProps} className={`candidates-table${canPick ? " pick-table" : ""}${widths.set ? " sized" : ""}`} style={widths.tableStyle}>
          <thead>
            <tr>
              <SortHeader column="name" label="Name" sort={headed} onSort={sortList} canSeeSalary={canSeeSalary} widths={widths}
                before={canPick && ids.length > 0 && <AllTick what="candidates" checked={ids.every((id) => pick.ids.has(id))} onChange={(on) => { pick.pick(hits.map((h) => personOf(h.candidate)), on); }} />} />
              {matchCol && <th {...widths.head("match", "Match")}>Match{widths.handle("match", "Match")}</th>}
              {cols.columns.map((col) => <SortHeader key={col} column={col} label={COLUMNS[col].header} sort={headed} onSort={sortList} canSeeSalary={canSeeSalary} widths={widths} move={moveColumn} />)}
              {folders.hasFolders && <th {...widths.head("folders", "In folders")}>In folders{widths.handle("folders", "In folders")}</th>}
              <ActsHead widths={widths} />
            </tr>
          </thead>
          <tbody>
            {hits.map((hit) => { const { candidate: c, matchedIn, cvSnippet } = hit; return (
              <Fragment key={c.id}>
                <tr {...rowProps(c, cvSnippet)}>
                  <td className="name-cell" {...folders.drag(c.id, pick.ids)}>
                    <WaName c={c} href={`#/candidates/${c.id}${search.hl}`} columns={cols.columns} before={canPick && <RowTick name={c.fullName} {...picking.tickProps(c.id)} />}>
                      {!cols.columns.includes("tags") && c.tags.length > 0 && <Chips labels={c.tags} />}
                      {matchedIn.length > 0 && <span className="found-in">{matchedIn.includes("cv") ? "in CV" : "in profile"}</span>}
                    </WaName>
                  </td>
                  {matchCol && <td className="col-match"><MatchLine hit={hit} showLevel={search.showLevel} inCell /></td>}
                  {cols.columns.map((col) => <td key={col} className={`col-${col}`}>{COLUMNS[col].cell(c, look)}</td>)}
                  {folders.hasFolders && <td className="col-folders"><InFolders names={inFolders(c.id)} /></td>}
                  <ActsCell>{acts(hit)}</ActsCell>
                </tr>
                {cvSnippet && (
                  <tr className="snippet-row">
                    <td colSpan={width}>
                      <span className="snippet-label">CV</span>…
                      {snippetParts(cvSnippet).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
                    </td>
                  </tr>
                )}
              </Fragment>
            ); })}
          </tbody>
        </table>
      </PinnedScroll>
    </>
  );
}
