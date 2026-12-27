// The Companies page's table: how things stand with each company at a glance
// (our open jobs, who was placed there, the fee, the last contact), in the
// columns each user chose, and at each row's end its contacts and a new job.
import { useRef } from "react";

import type { Schemas } from "../api/client";
import { COMPANY_TYPE } from "../labels";
import { BriefcaseIcon, MeetingIcon } from "./ActionIcons";
import { ColourDisc, companyInitials } from "./ColourDisc";
import { chipStyle, UNKNOWN_CATEGORY } from "./companyCategory";
import { CountryTag } from "./CountryTag";
import { type FolderView, InFolders, useInFolders } from "./folders/FolderView";
import { ACTS, ActsCell, ActsHead, AllTick, LastContactCell, RowAct, RowTick, Two } from "./list/Cells";
import { type ById, type CompanyFacts, type LastContact, useCompanyFacts, useLastContacts } from "./list/useByIds";
import { type ListColumns, ListSortHeader, useListColumns } from "./listColumns";
import { StaleTag } from "./StaleTag";
import { PinnedScroll } from "./StickyScrollbar";
import { useCan } from "./useCan";
import { useColumnMove } from "./useColumnMove";
import { useColumnWidths } from "./useColumnWidths";
import { useFieldSettings } from "./useFieldSettings";
import { useRowPicking } from "./useRowPicking";

type Company = Schemas["CompanySummary"];

/** What a cell needs besides the company. */
type Look = { fs: ReturnType<typeof useFieldSettings>; facts: ById<CompanyFacts>; last: ById<LastContact> };

/** Our open jobs there: how many, and the first of them; with none, whether they advertise jobs we are not on. */
function OpenJobs({ f }: { f: CompanyFacts | null | undefined }) {
  if (!f?.openJobs) return null;
  const { count, titles } = f.openJobs, ads = f.jobAds ?? 0, more = count - titles.length;
  const says = count > 0 ? `${titles.join(", ")}${more > 0 ? ` and ${String(more)} more` : ""}`
    : ads > 0 ? `${String(ads)} job ad${ads === 1 ? "" : "s"} out, none with us` : "None";
  return <span className="co-jobs"><b className={count > 0 ? "many" : undefined}>{count}</b><small title={says}>{says}</small></span>;
}

function Terms({ f }: { f: CompanyFacts | null | undefined }) {
  if (!f) return null;
  if (!f.fee) return <span className="muted">No terms saved</span>;
  const { lowest, highest } = f.fee;
  return <Two under="Of a year's pay">{lowest === highest ? `${lowest}%` : `${lowest}% to ${highest}%`}</Two>;
}

/** The columns after the name: their heading and cell. */
const CELLS = {
  category: { label: "Category", cell: (c: Company, { fs }: Look) => (
    <span className="category-chip" style={chipStyle(fs.color("company_category", c.category ?? UNKNOWN_CATEGORY))}>
      {fs.label("company_category", c.category ?? UNKNOWN_CATEGORY)}
    </span>
  ) },
  openJobs: { label: "Open jobs", cell: (c: Company, { facts }: Look) => <OpenJobs f={facts(c.id)} /> },
  placed: { label: "Placed", cell: (c: Company, { facts }: Look) => { const n = facts(c.id)?.placed; return n == null ? null : <b className={n > 0 ? "co-placed many" : "co-placed"}>{n}</b>; } },
  terms: { label: "Terms", cell: (c: Company, { facts }: Look) => <Terms f={facts(c.id)} /> },
  lastContact: { label: "Last contact", cell: (c: Company, { last }: Look) => <LastContactCell last={last(c.id)} /> },
  type: { label: "Type", cell: (c: Company) => COMPANY_TYPE[c.type] },
  industry: { label: "Industry", cell: (c: Company) => c.industry },
  city: { label: "City", cell: (c: Company) => c.city },
  website: { label: "Website", cell: (c: Company) => c.website && <a href={c.website} target="_blank" rel="noreferrer">{c.website.replace(/^https?:\/\//, "")}</a> },
  linkedin: { label: "LinkedIn", cell: (c: Company) => c.linkedinUrl && (
    <a href={c.linkedinUrl} target="_blank" rel="noreferrer" aria-label={`${c.name} on LinkedIn`}>{c.linkedinUrl.replace(/^https:\/\/www\.linkedin\.com\/(company\/)?/, "")}</a>
  ) },
  owner: { label: "Owner", cell: (c: Company) => (c.ownerId ? c.ownerName ?? "Someone who left" : <span className="muted">Nobody</span>) },
};
type Cell = keyof typeof CELLS;
/** The columns' names, for Columns. */
export const COMPANY_COLUMN_LABELS = Object.fromEntries(Object.entries(CELLS).map(([k, v]) => [k, v.label])) as Record<Cell, string>;
/** The columns the list sorts by (CompanySort), the name too. */
const SORTED_BY = new Set<string>(["name", "category", "type", "industry", "city"]);
/** Off until ticked: under a name are its industry and city. */
const OFF: Cell[] = ["type", "industry", "city", "website", "linkedin", "owner"];

/** The companies list's columns: all but what this person may not see. */
export function useCompanyColumns(): ListColumns<Cell> {
  const may = { openJobs: useCan("jobs:read"), placed: useCan("placements:read"), lastContact: useCan("notes:read") };
  return useListColumns<Cell>("companies", (Object.keys(CELLS) as Cell[]).filter((k) => !(k in may) || may[k as keyof typeof may]), OFF);
}

export function CompanyTable({ companies, empty, columns, sort, onSort, chosen, onChoose, onClear, folders }: {
  companies: Company[];
  /** Said when there are none. */
  empty: string;
  columns: ListColumns<Cell>;
  sort: string; onSort: (s: string) => void;
  /** Chosen, to put in a folder; without onChoose nothing can be done with them. */
  chosen: ReadonlySet<string>;
  onChoose?: (ids: string[], on: boolean) => void;
  onClear: () => void;
  folders: FolderView;
}) {
  const fs = useFieldSettings();
  const canCreateJob = useCan("jobs:create"), canSeeContacts = useCan("contacts:read");
  const ids = companies.map((c) => c.id);
  const shows = (k: Cell) => columns.shown.includes(k);
  const look: Look = {
    fs,
    facts: useCompanyFacts(ids, shows("openJobs") || shows("placed") || shows("terms")),
    last: useLastContacts("company", ids, shows("lastContact")),
  };
  const picking = useRowPicking({ ids, chosen, set: (some, on) => { onChoose?.(some, on); }, clear: onClear, enabled: !!onChoose });
  const inFolders = useInFolders(folders, ids);
  const tableRef = useRef<HTMLTableElement>(null);
  const moveColumn = useColumnMove(tableRef, columns.shown, columns.move);
  const widths = useColumnWidths("companies", ["name", ...columns.shown, ...(folders.hasFolders ? ["folders"] : []), ACTS], tableRef);
  return (
    <>
      {(widths.set || columns.orderChanged) && (
        <div className="widths-reset">
          {columns.orderChanged && <button type="button" className="link small" onClick={columns.resetOrder}>Reset column order</button>}
          {widths.set && <button type="button" className="link small" onClick={widths.reset}>Reset column widths</button>}
        </div>
      )}
      <PinnedScroll>
        <table ref={tableRef} {...picking.tableProps} className={`companies-table${onChoose ? " pick-table" : ""}${widths.set ? " sized" : ""}`} style={widths.tableStyle}>
          <thead>
            <tr>
              <ListSortHeader column="name" label="Name" sort={sort} sortable onSort={onSort} widths={widths}
                before={onChoose && ids.length > 0 && <AllTick what="companies" checked={ids.every((id) => chosen.has(id))} onChange={(on) => { onChoose(ids, on); }} />} />
              {columns.shown.map((k) => <ListSortHeader key={k} column={k} label={CELLS[k].label} sort={sort} sortable={SORTED_BY.has(k)}
                onSort={onSort} widths={widths} move={moveColumn.props(k)} />)}
              {folders.hasFolders && <th {...widths.head("folders", "In folders")}>In folders{widths.handle("folders", "In folders")}</th>}
              <ActsHead widths={widths} />
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => {
              const category = fs.label("company_category", c.category ?? UNKNOWN_CATEGORY);
              const under = [shows("industry") ? "" : c.industry, shows("city") ? "" : c.city].filter(Boolean).join(", ");
              return (
                <tr key={c.id} {...picking.rowProps(c.id)}>
                  <td className="name-cell" {...folders.drag(c.id, chosen)}>
                    {/* Its initials in its category's colour (Signed client, Prospective client...). */}
                    <span className="wa-who">
                      {onChoose && <RowTick name={c.name} {...picking.tickProps(c.id)} />}
                      <ColourDisc letters={companyInitials(c.name)} color={fs.color("company_category", c.category ?? UNKNOWN_CATEGORY)} said={`Category: ${category}`} />
                      <span className="wa-name">
                        <span className="who-name"><a href={`#/companies/${c.id}`}>{c.name}</a> <CountryTag country={c.country} /> <StaleTag touchedAt={c.touchedAt} /></span>
                        {under && <small className="who-under">{under}</small>}
                      </span>
                    </span>
                  </td>
                  {columns.shown.map((k) => <td key={k} className={`col-${k}`}>{CELLS[k].cell(c, look)}</td>)}
                  {folders.hasFolders && <td className="col-folders"><InFolders names={inFolders(c.id)} /></td>}
                  <ActsCell>
                    {canSeeContacts && <RowAct label={`Contacts at ${c.name}`} icon={<MeetingIcon />} href={`#/companies/${c.id}?tab=contacts`} />}
                    {canCreateJob && <RowAct label={`Create a job for ${c.name}`} icon={<BriefcaseIcon />} href={`#/companies/${c.id}?tab=jobs&add=job`} />}
                  </ActsCell>
                </tr>
              );
            })}
            {companies.length === 0 && <tr><td colSpan={columns.shown.length + (folders.hasFolders ? 3 : 2)} className="muted">{empty}</td></tr>}
          </tbody>
        </table>
      </PinnedScroll>
    </>
  );
}
