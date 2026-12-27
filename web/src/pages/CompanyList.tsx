import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { downloadExport } from "../api/files";
import { companiesKey } from "../api/keys";
import { PlusIcon } from "../components/ActionIcons";
import { contactCalls } from "../components/CallMenu";
import { UNKNOWN_CATEGORY } from "../components/companyCategory";
import { CompanyForm } from "../components/CompanyForm";
import { COMPANY_COLUMN_LABELS, CompanyTable, useCompanyColumns } from "../components/CompanyTable";
import { ExportButton } from "../components/ExportButton";
import { FoldersButton, useFolderView, WithFolders } from "../components/folders/FolderView";
import { BesideHead } from "../components/list/beside/BesideHead";
import { ChosenBeside } from "../components/list/beside/ChosenBeside";
import { FOLDER_LOOK } from "../components/list/beside/chosen";
import { useKept } from "../components/list/beside/kept";
import { LookSwitch, useLook } from "../components/list/beside/looks";
import { BroughtIntoView } from "../components/list/BroughtIntoView";
import { companyFilter, type CompanyFilters, NO_COMPANY_FILTERS } from "../components/list/companyFilters";
import { ListFoot, ListHead } from "../components/list/ListHead";
import { useReach } from "../components/list/useReach";
import { useCompanyViews } from "../components/list/views/listViews";
import { ViewChips } from "../components/list/views/ViewChips";
import { ListColumnPicker, onceEach, useListSort } from "../components/listColumns";
import { OwnerFilter, useOwners, useOwnersChip } from "../components/OwnerFilter";
import { BooleanSearchBox, ListSearchError, looksBoolean } from "../components/search/BooleanSearchBox";
import { type FilterChip, FilterChips, FilterSelect, ListFilters } from "../components/search/ListFilters";
import { QuietFilter, quietFor } from "../components/search/QuietFilter";
import { type Person, PickBar, SeparateEmail } from "../components/SeparateEmail";
import { StaleCheck } from "../components/StaleTag";
import { useCan } from "../components/useCan";
import { useDebounced } from "../components/useDebounced";
import { useFieldSettings } from "../components/useFieldSettings";
import { hashParam } from "../hashQuery";
import { COMPANY_TYPE, keysOf } from "../labels";
import { CompaniesBeside } from "./companies/CompaniesBeside";

/** The columns the list sorts by, each way (CompanySort), the name too. */
const SORTS: Schemas["CompanySort"][] = ["name", "name_desc", "category", "category_desc", "type", "type_desc", "industry", "industry_desc", "city", "city_desc"];

/** Search, filter and add companies. */
export function CompanyList({ canCreate, canExport = false, canFolders = false, meId = "", permissions = [] }: {
  canCreate: boolean; canExport?: boolean; canFolders?: boolean; meId?: string;
  /** For what is shown beside the list. */
  permissions?: Permission[];
}) {
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const [filters, setFilters] = useState<CompanyFilters>(() => ({ ...NO_COMPANY_FILTERS, stale: hashParam("stale") === "1" })); // from the morning email's link
  const set = (more: Partial<CompanyFilters>) => { setFilters((f) => ({ ...f, ...more })); };
  const { type, category, stale } = filters;
  const canLeads = useCan("leads:read"), canJobs = useCan("jobs:read"), canNotes = useCan("notes:read"); // what two of the filters look through
  const [owners, setOwners] = useOwners(); // whose: kept in the address
  const ownerChip = useOwnersChip(owners, meId);
  const [filtering, setFiltering] = useState(false); // the Filters panel is open
  const fs = useFieldSettings();
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set()); // to put in a folder
  const folders = useFolderView("company", canFolders, meId, () => { setChosen(new Set()); });
  const folder = folders.filter;
  const choose = (ids: string[], on: boolean) => {
    setChosen((cur) => {
      const next = new Set(cur);
      for (const id of ids) { if (on) next.add(id); else next.delete(id); }
      return next;
    });
  };
  const [look, setLook] = useLook("companies"), beside = look === "details";
  const kept = useKept<Schemas["CompanySummary"]>(); // what is typed beside the list and not saved, in both looks
  const [writing, setWriting] = useState<Person | null>(null); // the email being written to one of a company's people
  const reach = useReach("contact", { onEmail: permissions.includes("emails:send") ? setWriting : undefined, writing: writing !== null });
  const typed = useDebounced(q, 350); // one search once typing pauses
  const sorting = useListSort<Schemas["CompanySort"]>("companies", SORTS);
  const sorted = sorting.sort !== "newest";
  const list = useInfiniteQuery({
    queryKey: [...companiesKey, typed, filters, folder, owners, sorting.sort],
    enabled: folders.ready,
    initialPageParam: null as string | number | null,
    queryFn: async ({ pageParam }) => {
      const query: ReturnType<typeof companyFilter> & { q?: string; boolean?: string; owner?: string[]; limit: number;
        cursor?: string; sort?: Schemas["CompanySort"]; offset?: number } = { limit: 100, ...companyFilter(filters, folder) };
      // A sorted list pages by position, the newest first by cursor.
      if (typeof pageParam === "number") query.offset = pageParam;
      else if (pageParam) query.cursor = pageParam;
      if (sorted) query.sort = sorting.sort;
      if (typed.trim()) query[looksBoolean(typed) ? "boolean" : "q"] = typed.trim(); // AND, OR, NOT…: a boolean search
      if (owners.length > 0) query.owner = owners;
      return unwrap(await api.GET("/v1/companies", { params: { query } }));
    },
    getNextPageParam: (last) => (sorted ? last.nextOffset ?? null : last.nextCursor),
  });
  // A sorted list pages by position: a company that moved between pages is shown once (review of 1.265.0).
  const items = list.data && onceEach(list.data.pages.flatMap((page) => page.items));
  const columns = useCompanyColumns();
  const views = useCompanyViews({
    folders, listed: items !== undefined,
    shown: { q, byMeaning: false, filters, owners, folder: folder ?? null, sort: sorting.sort },
    show: (s) => { setQ(s.q); setFilters(s.filters); setOwners(s.owners); folders.open(s.folder); sorting.set(SORTS.find((x) => x === s.sort) ?? "newest"); },
  });
  // The filters on, as chips under the search bar; their number is on the Filters button.
  const chips: FilterChip[] = [
    ...(type ? [{ label: `Type: ${COMPANY_TYPE[type]}`, clear: () => { set({ type: "" }); } }] : []),
    ...(category ? [{ label: `Category: ${fs.label("company_category", category)}`, clear: () => { set({ category: "" }); } }] : []),
    ...(ownerChip ? [{ label: ownerChip, clear: () => { setOwners([]); } }] : []),
    ...(filters.hiringElsewhere ? [{ label: "Hiring, no job with us", clear: () => { set({ hiringElsewhere: false }); } }] : []),
    ...(filters.quietDays !== null ? [{ label: `Quiet for ${quietFor(filters.quietDays)}`, clear: () => { set({ quietDays: null }); } }] : []),
    ...(stale ? [{ label: "Not touched in a year", clear: () => { set({ stale: false }); } }] : []),
  ];
  const clearAll = () => { setFilters(NO_COMPANY_FILTERS); setOwners([]); };

  const exportAs = (format: string) => {
    const query = new URLSearchParams({ format });
    if (typed.trim()) query.set(looksBoolean(typed) ? "boolean" : "q", typed.trim());
    for (const [name, value] of Object.entries(companyFilter(filters, folder))) query.set(name, String(value));
    for (const o of owners) query.append("owner", o);
    return downloadExport(`/v1/companies/export?${query.toString()}`);
  };
  const none = () => { setChosen(new Set()); };
  const empty = q || chips.length > 0 ? "No companies match."
    : folder ? "Nothing in this folder yet: choose companies under All companies, then Add to folder (or drag them onto it)." : "No companies yet.";

  const searchBox = <BooleanSearchBox value={q} onChange={setQ} label="Search companies" placeholder="Name, website or phone" />;
  const filterPanel = (
    <ListFilters wide={!beside} on={chips.length} open={filtering} onOpen={setFiltering} onClearAll={clearAll}>
      <FilterSelect label="Type" value={type} onChange={(v) => { set({ type: v as CompanyFilters["type"] }); }}>
        <option value="">All types</option>
        {keysOf(COMPANY_TYPE).map((t) => <option key={t} value={t}>{COMPANY_TYPE[t]}</option>)}
      </FilterSelect>
      <FilterSelect label="Category" value={category} onChange={(v) => { set({ category: v }); }}>
        <option value="">All categories</option>
        {fs.options("company_category").filter((o) => o.key !== UNKNOWN_CATEGORY).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </FilterSelect>
      <OwnerFilter value={owners} onChange={setOwners} meId={meId} />
      {canLeads && canJobs && (
        <FilterSelect label="Hiring" value={filters.hiringElsewhere ? "elsewhere" : ""} onChange={(v) => { set({ hiringElsewhere: v === "elsewhere" }); }}>
          <option value="">Any</option>
          <option value="elsewhere">Hiring, no job with us</option>
        </FilterSelect>
      )}
      {canNotes && <QuietFilter label="Quiet for" value={filters.quietDays} onChange={(quietDays) => { set({ quietDays }); }} />}
      <StaleCheck on={stale} onChange={(on) => { set({ stale: on }); }} />
    </ListFilters>
  );
  const looks = <LookSwitch list="companies" value={look} onChange={setLook} />;
  const add = () => { setAdding(true); };
  const howItWent = (
    <>
      {!filtering && !views.said && <FilterChips chips={chips} onClearAll={clearAll} />}
      <ListSearchError error={list.error} />
    </>
  );
  const listed = items ?? [];
  const shownRows = { count: listed.length, more: list.hasNextPage, all: listed.length > 0 && listed.every((c) => chosen.has(c.id)), onAll: () => { choose(listed.map((c) => c.id), true); } };

  return (
    <main className={`list-page${beside ? " in-cvs" : " list-look"}`}>
      {!beside && (
        <ListHead title="Companies" count={items && (views.total ?? items.length)} more={views.total === undefined && list.hasNextPage} what={["company", "companies"]}>
          {searchBox}
          {filterPanel}
          {canCreate && !adding && <button type="button" className="add-btn" onClick={add}><PlusIcon />Add company</button>}
        </ListHead>
      )}
      {/* At one place in both looks, so that what is written stays when the other is chosen. */}
      {adding && (
        <BroughtIntoView>
          <CompanyForm
            company={null}
            onDone={() => { setAdding(false); }}
            onSaved={(c) => { window.location.hash = `#/companies/${c.id}`; }}
          />
        </BroughtIntoView>
      )}
      {writing && <BroughtIntoView><SeparateEmail people={[writing]} onClose={() => { setWriting(null); }} /></BroughtIntoView>}
      {reach.dialog}
      {(beside || kept.unsaved) && (
        <CompaniesBeside kept={kept} shown={beside} permissions={permissions} empty={empty}
          found={{ key: JSON.stringify([typed, filters, folder, owners, sorting.sort]), items: listed, waiting: !items && !list.error, failed: list.isError, hasMore: list.hasNextPage, loadingMore: list.isFetchingNextPage, nextOf: () => { void list.fetchNextPage(); } }}
          chosen={chosen} onChoose={canFolders ? (id, on) => { choose([id], on); } : undefined}
          ways={(c) => reach.ways({ id: c.id, name: c.fullName, email: c.email, calls: contactCalls(c, permissions.includes("notes:create")) })}
          chosenBar={canFolders && chosen.size > 0 ? <ChosenBeside count={chosen.size} onClear={none} shown={shownRows}>{folders.actions([...chosen], FOLDER_LOOK)}</ChosenBeside> : null}
          head={beside && (
            <BesideHead title="Companies" looks={looks} search={<>{searchBox}{filterPanel}</>} views={views} folders={folders} all="All companies"
              add={canCreate && !adding && <button type="button" className="cvs-add" aria-label="Add company" title="Add company" onClick={add}><PlusIcon /></button>}
              more={[{ label: "Possible duplicates", href: "#/companies/duplicates" }]} onExport={canExport ? exportAs : undefined}>
              {howItWent}
            </BesideHead>
          )} />
      )}
      {!beside && howItWent}
      {!beside && (
        <WithFolders view={folders} above={<ViewChips views={views} tools={<>
          <a className="dupes-link" href="#/companies/duplicates">Possible duplicates</a>
          <FoldersButton view={folders} />
          <ListColumnPicker columns={columns} labels={COMPANY_COLUMN_LABELS} />
          {canExport && <ExportButton icon what="companies" run={exportAs} />}
          {looks}
        </>} />}>
          {items && (
            <>
              <span className="visually-hidden" role="status">{items.length}{list.hasNextPage ? "+" : ""} compan{items.length === 1 ? "y" : "ies"}</span>
              <CompanyTable companies={items} empty={empty} columns={columns} folders={folders} chosen={chosen} onChoose={canFolders ? choose : undefined} onClear={none}
                sort={sorting.sort} onSort={(s) => { sorting.set(s as Schemas["CompanySort"]); }} />
              <ListFoot shown={items.length} more={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => { void list.fetchNextPage(); }} />
              {canFolders && (
                <div className="pick-float">
                  <PickBar count={chosen.size} onClear={none} shown={shownRows}>
                    {folders.actions([...chosen])}
                  </PickBar>
                </div>
              )}
            </>
          )}
        </WithFolders>
      )}
    </main>
  );
}
