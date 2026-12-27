import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { downloadExport } from "../api/files";
import { companiesKey } from "../api/keys";
import { PlusIcon } from "../components/ActionIcons";
import { UNKNOWN_CATEGORY } from "../components/companyCategory";
import { CompanyForm } from "../components/CompanyForm";
import { COMPANY_COLUMN_LABELS, CompanyTable, useCompanyColumns } from "../components/CompanyTable";
import { ExportButton } from "../components/ExportButton";
import { useFolderView, WithFolders } from "../components/folders/FolderView";
import { ListFoot, ListHead } from "../components/list/ListHead";
import { ListColumnPicker, onceEach, useListSort } from "../components/listColumns";
import { OwnerFilter, useOwners, useOwnersChip } from "../components/OwnerFilter";
import { BooleanSearchBox, ListSearchError, looksBoolean } from "../components/search/BooleanSearchBox";
import { type FilterChip, FilterChips, FilterSelect, ListFilters } from "../components/search/ListFilters";
import { PickBar } from "../components/SeparateEmail";
import { StaleCheck } from "../components/StaleTag";
import { useDebounced } from "../components/useDebounced";
import { useFieldSettings } from "../components/useFieldSettings";
import { hashParam } from "../hashQuery";
import { COMPANY_TYPE, keysOf } from "../labels";

type TypeFilter = "" | Schemas["CompanyType"];

/** The columns the list sorts by, each way (CompanySort), the name too. */
const SORTS: Schemas["CompanySort"][] = ["name", "name_desc", "category", "category_desc", "type", "type_desc", "industry", "industry_desc", "city", "city_desc"];

/** Search, filter and add companies. */
export function CompanyList({ canCreate, canExport = false, canFolders = false, meId = "" }: { canCreate: boolean; canExport?: boolean; canFolders?: boolean; meId?: string }) {
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const [type, setType] = useState<TypeFilter>("");
  const [category, setCategory] = useState("");
  const [stale, setStale] = useState(() => hashParam("stale") === "1"); // from the morning email's link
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
  const typed = useDebounced(q, 350); // one search once typing pauses
  const sorting = useListSort<Schemas["CompanySort"]>("companies", SORTS);
  const sorted = sorting.sort !== "newest";
  const list = useInfiniteQuery({
    queryKey: [...companiesKey, typed, type, category, stale, folder, owners, sorting.sort],
    enabled: folders.ready,
    initialPageParam: null as string | number | null,
    queryFn: async ({ pageParam }) => {
      const query: { q?: string; boolean?: string; type?: Schemas["CompanyType"]; category?: string; stale?: boolean; folder?: string; owner?: string[]; limit: number;
        cursor?: string; sort?: Schemas["CompanySort"]; offset?: number } = { limit: 100 };
      // A sorted list pages by position, the newest first by cursor.
      if (typeof pageParam === "number") query.offset = pageParam;
      else if (pageParam) query.cursor = pageParam;
      if (sorted) query.sort = sorting.sort;
      if (folder) query.folder = folder;
      if (typed.trim()) query[looksBoolean(typed) ? "boolean" : "q"] = typed.trim(); // AND, OR, NOT…: a boolean search
      if (type) query.type = type;
      if (category) query.category = category;
      if (stale) query.stale = true;
      if (owners.length > 0) query.owner = owners;
      return unwrap(await api.GET("/v1/companies", { params: { query } }));
    },
    getNextPageParam: (last) => (sorted ? last.nextOffset ?? null : last.nextCursor),
  });
  // A sorted list pages by position: a company that moved between pages is shown once (review of 1.265.0).
  const items = list.data && onceEach(list.data.pages.flatMap((page) => page.items));
  const columns = useCompanyColumns();
  // The filters on, as chips under the search bar; their number is on the Filters button.
  const chips: FilterChip[] = [
    ...(type ? [{ label: `Type: ${COMPANY_TYPE[type]}`, clear: () => { setType(""); } }] : []),
    ...(category ? [{ label: `Category: ${fs.label("company_category", category)}`, clear: () => { setCategory(""); } }] : []),
    ...(ownerChip ? [{ label: ownerChip, clear: () => { setOwners([]); } }] : []),
    ...(stale ? [{ label: "Not touched in a year", clear: () => { setStale(false); } }] : []),
  ];
  const clearAll = () => { setType(""); setCategory(""); setOwners([]); setStale(false); };

  const exportAs = (format: string) => {
    const query = new URLSearchParams({ format });
    if (folder) query.set("folder", folder);
    if (typed.trim()) query.set(looksBoolean(typed) ? "boolean" : "q", typed.trim());
    if (type) query.set("type", type);
    if (category) query.set("category", category);
    if (stale) query.set("stale", "true");
    for (const o of owners) query.append("owner", o);
    return downloadExport(`/v1/companies/export?${query.toString()}`);
  };
  const none = () => { setChosen(new Set()); };
  const empty = q || type || category || stale || owners.length > 0 ? "No companies match."
    : folder ? "Nothing in this folder yet: choose companies under All companies, then Add to folder (or drag them onto it)." : "No companies yet.";

  return (
    <main className="list-page list-look">
      <ListHead title="Companies" count={items?.length} more={list.hasNextPage} what={["company", "companies"]}>
        <BooleanSearchBox value={q} onChange={setQ} label="Search companies" placeholder="Name, website or phone" />
        <ListFilters wide on={chips.length} open={filtering} onOpen={setFiltering} onClearAll={clearAll}>
          <FilterSelect label="Type" value={type} onChange={(v) => { setType(v as TypeFilter); }}>
            <option value="">All types</option>
            {keysOf(COMPANY_TYPE).map((t) => <option key={t} value={t}>{COMPANY_TYPE[t]}</option>)}
          </FilterSelect>
          <FilterSelect label="Category" value={category} onChange={setCategory}>
            <option value="">All categories</option>
            {fs.options("company_category").filter((o) => o.key !== UNKNOWN_CATEGORY).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </FilterSelect>
          <OwnerFilter value={owners} onChange={setOwners} meId={meId} />
          <StaleCheck on={stale} onChange={setStale} />
        </ListFilters>
        {canCreate && !adding && <button type="button" className="add-btn" onClick={() => { setAdding(true); }}><PlusIcon />Add company</button>}
      </ListHead>
      {adding && (
        <CompanyForm
          company={null}
          onDone={() => { setAdding(false); }}
          onSaved={(c) => { window.location.hash = `#/companies/${c.id}`; }}
        />
      )}
      {!filtering && <FilterChips chips={chips} onClearAll={clearAll} />}
      <ListSearchError error={list.error} />
      <WithFolders view={folders} tools={<>
        <a className="dupes-link" href="#/companies/duplicates">Possible duplicates</a>
        <ListColumnPicker columns={columns} labels={COMPANY_COLUMN_LABELS} />
        {canExport && <ExportButton icon what="companies" run={exportAs} />}
      </>}>
        {items && (
          <>
            <span className="visually-hidden" role="status">{items.length}{list.hasNextPage ? "+" : ""} compan{items.length === 1 ? "y" : "ies"}</span>
            <CompanyTable companies={items} empty={empty} columns={columns} folders={folders} chosen={chosen} onChoose={canFolders ? choose : undefined} onClear={none}
              sort={sorting.sort} onSort={(s) => { sorting.set(s as Schemas["CompanySort"]); }} />
            <ListFoot shown={items.length} more={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => { void list.fetchNextPage(); }} />
            {canFolders && (
              <div className="pick-float">
                <PickBar count={chosen.size} onClear={none}
                  shown={{ count: items.length, more: list.hasNextPage, all: items.length > 0 && items.every((c) => chosen.has(c.id)), onAll: () => { choose(items.map((c) => c.id), true); } }}>
                  {folders.actions([...chosen])}
                </PickBar>
              </div>
            )}
          </>
        )}
      </WithFolders>
    </main>
  );
}
