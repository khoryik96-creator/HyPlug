import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type ContactSummary, type Permission, type Schemas, unwrap } from "../api/client";
import { contactsKey } from "../api/keys";
import { contactCalls } from "../components/CallMenu";
import { ExportButton } from "../components/ExportButton";
import { downloadExport } from "../api/files";
import { MailManyIcon, PlusIcon } from "../components/ActionIcons";
import { BesideHead } from "../components/list/beside/BesideHead";
import { ChosenBeside } from "../components/list/beside/ChosenBeside";
import { EMAIL_MAX, FOLDER_LOOK } from "../components/list/beside/chosen";
import { useKept } from "../components/list/beside/kept";
import { LookSwitch, useLook } from "../components/list/beside/looks";
import { BroughtIntoView } from "../components/list/BroughtIntoView";
import { contactFilter, type ContactFilters, NO_CONTACT_FILTERS, NOT_SET } from "../components/list/contactFilters";
import { ListFoot, ListHead } from "../components/list/ListHead";
import { useReach } from "../components/list/useReach";
import { useContactViews } from "../components/list/views/listViews";
import { ViewChips } from "../components/list/views/ViewChips";
import { useCan } from "../components/useCan";
import { ContactForm } from "../components/ContactForm";
import { CONTACT_COLUMN_LABELS, ContactTable, useContactColumns } from "../components/ContactTable";
import { ListColumnPicker, onceEach, useListSort } from "../components/listColumns";
import { useDebounced } from "../components/useDebounced";
import { BooleanSearchBox, ListSearchError, looksBoolean } from "../components/search/BooleanSearchBox";
import { FoldersButton, useFolderView, useInFolders, WithFolders } from "../components/folders/FolderView";
import { type Person, PickBar, SeparateEmail } from "../components/SeparateEmail";
import { contactPerson, usePicked } from "../components/usePicked";
import { useFieldSettings } from "../components/useFieldSettings";
import { hashParam } from "../hashQuery";
import { StaleCheck } from "../components/StaleTag";
import { OwnerFilter, useOwners, useOwnersChip } from "../components/OwnerFilter";
import { type FilterChip, FilterChips, FilterSelect, ListFilters } from "../components/search/ListFilters";
import { QuietFilter, quietFor } from "../components/search/QuietFilter";
import { ContactsBeside } from "./contacts/ContactsBeside";

/** The columns the contacts list sorts by, each way (ContactSort). */
const CONTACT_SORTS: Schemas["ContactSort"][] = ["name", "name_desc", "role", "role_desc", "status", "status_desc", "title", "title_desc", "email", "email_desc"];

/** Search and add contacts across all companies; filter by role, whether they still work there, open jobs and how long it is quiet. */
export function ContactList({ canCreate, canExport = false, canEmail = false, canFolders = false, meId = "", permissions = [] }: {
  canCreate: boolean; canExport?: boolean; canEmail?: boolean; canFolders?: boolean; meId?: string;
  /** For what is shown beside the list. */
  permissions?: Permission[];
}) {
  const fs = useFieldSettings();
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const [filters, setFilters] = useState<ContactFilters>(() => ({ ...NO_CONTACT_FILTERS, stale: hashParam("stale") === "1" })); // from the morning email's link
  const set = (more: Partial<ContactFilters>) => { setFilters((f) => ({ ...f, ...more })); };
  const { role, status, stale } = filters;
  const [owners, setOwners] = useOwners(); // whose: kept in the address
  const ownerChip = useOwnersChip(owners, meId);
  const [filtering, setFiltering] = useState(false); // the Filters panel is open
  const [adding, setAdding] = useState(false);
  const pick = usePicked();
  const folders = useFolderView("contact", canFolders, meId, pick.clear);
  const folder = folders.filter;
  const canPick = canEmail || canFolders; // rows are chosen to email or to put in a folder
  const [writing, setWriting] = useState<{ to: Person[]; chosen: boolean } | null>(null); // the email being written: to those chosen, or to one from their row
  const canCall = useCan("notes:create"); // a call is written up as a note
  const canJobs = useCan("jobs:read"), canNotes = useCan("notes:read"); // what two of the filters look through
  const reach = useReach("contact", { onEmail: canEmail ? (to) => { setWriting({ to: [to], chosen: false }); } : undefined, writing: writing !== null });
  const [look, setLook] = useLook("contacts"), beside = look === "details";
  const kept = useKept<ContactSummary>(); // what is typed beside the list and not saved, in both looks
  const typed = useDebounced(q, 350); // one search once typing pauses
  const columns = useContactColumns(true);
  const sorting = useListSort<Schemas["ContactSort"]>("contacts", CONTACT_SORTS);
  const sorted = sorting.sort !== "newest";
  const list = useInfiniteQuery({
    queryKey: [...contactsKey, typed, filters, folder, owners, sorting.sort],
    enabled: folders.ready,
    queryFn: async ({ pageParam }) => unwrap(await api.GET("/v1/contacts", { params: { query: {
      limit: 100,
      ...(typed.trim() ? { [looksBoolean(typed) ? "boolean" : "q"]: typed.trim() } : {}), // AND, OR, NOT…: a boolean search
      ...contactFilter(filters, folder),
      ...(owners.length > 0 ? { owner: owners } : {}),
      ...(sorted ? { sort: sorting.sort } : {}),
      // A sorted list pages by position, the newest first by cursor.
      ...(typeof pageParam === "number" ? { offset: pageParam } : pageParam ? { cursor: pageParam } : {}),
    } } })),
    initialPageParam: null as string | number | null,
    getNextPageParam: (last) => (sorted ? last.nextOffset ?? null : last.nextCursor),
  });
  // A sorted list pages by position: a contact that moved between pages is shown once (review of 1.265.0).
  const contacts = list.data && onceEach(list.data.pages.flatMap((page) => page.items));
  const views = useContactViews({
    folders, listed: contacts !== undefined,
    shown: { q, byMeaning: false, filters, owners, folder: folder ?? null, sort: sorting.sort },
    show: (s) => { setQ(s.q); setFilters(s.filters); setOwners(s.owners); folders.open(s.folder); sorting.set(CONTACT_SORTS.find((x) => x === s.sort) ?? "newest"); },
  });
  const inFolders = useInFolders(folders, contacts?.map((c) => c.id) ?? []);
  // The filters on, as chips under the search bar; their number is on the Filters button.
  const chips: FilterChip[] = [
    ...(role ? [{ label: role === NOT_SET ? "Role not set" : `Role: ${fs.label("contact_role", role)}`, clear: () => { set({ role: "" }); } }] : []),
    ...(status ? [{ label: status === "left" ? "Has left" : "Still there", clear: () => { set({ status: "" }); } }] : []),
    ...(ownerChip ? [{ label: ownerChip, clear: () => { setOwners([]); } }] : []),
    ...(filters.withOpenJobs ? [{ label: "With open jobs", clear: () => { set({ withOpenJobs: false }); } }] : []),
    ...(filters.quietDays !== null ? [{ label: `Quiet for ${quietFor(filters.quietDays)}`, clear: () => { set({ quietDays: null }); } }] : []),
    ...(stale ? [{ label: "Not touched in a year", clear: () => { set({ stale: false }); } }] : []),
  ];
  const clearAll = () => { setFilters(NO_CONTACT_FILTERS); setOwners([]); };

  const exportAs = (format: string) => {
    const query = new URLSearchParams({ format });
    if (typed.trim()) query.set(looksBoolean(typed) ? "boolean" : "q", typed.trim());
    for (const [name, value] of Object.entries(contactFilter(filters, folder))) query.set(name, String(value));
    for (const o of owners) query.append("owner", o);
    return downloadExport(`/v1/contacts/export?${query.toString()}`);
  };

  const searchBox = <BooleanSearchBox value={q} onChange={setQ} label="Search contacts" placeholder="Name, title, email or phone" />;
  const filterPanel = (
    <ListFilters wide={!beside} on={chips.length} open={filtering} onOpen={setFiltering} onClearAll={clearAll}>
      <FilterSelect label="Role" value={role} onChange={(v) => { set({ role: v }); }}>
        <option value="">All roles</option>
        {fs.options("contact_role").map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        <option value={NOT_SET}>Role not set</option>
      </FilterSelect>
      <FilterSelect label="Status" value={status} onChange={(v) => { set({ status: v as ContactFilters["status"] }); }}>
        <option value="">Everyone</option>
        <option value="active">Still there</option>
        <option value="left">Has left</option>
      </FilterSelect>
      <OwnerFilter value={owners} onChange={setOwners} meId={meId} />
      {canJobs && (
        <FilterSelect label="Jobs" value={filters.withOpenJobs ? "open" : ""} onChange={(v) => { set({ withOpenJobs: v === "open" }); }}>
          <option value="">Any</option>
          <option value="open">With open jobs</option>
        </FilterSelect>
      )}
      {canNotes && <QuietFilter label="Quiet for" value={filters.quietDays} onChange={(quietDays) => { set({ quietDays }); }} />}
      <StaleCheck on={stale} onChange={(on) => { set({ stale: on }); }} />
    </ListFilters>
  );
  const looks = <LookSwitch list="contacts" value={look} onChange={setLook} />;
  const add = () => { setAdding(true); };
  const howItWent = (
    <>
      {!filtering && !views.said && <FilterChips chips={chips} onClearAll={clearAll} />}
      <ListSearchError error={list.error} />
    </>
  );
  const items = contacts ?? [];
  const empty = q || chips.length > 0 ? "No contacts match." : folder ? "Nothing in this folder yet: choose contacts under All contacts, then Add to folder (or drag them onto it)." : "No contacts yet.";
  const emailChosen = canEmail ? () => { setWriting({ to: pick.people, chosen: true }); } : undefined;
  const shownRows = { count: items.length, more: list.hasNextPage, all: items.length > 0 && items.every((c) => pick.ids.has(c.id)), onAll: () => { pick.pick(items.map(contactPerson), true); } };
  const choose = canPick ? (cs: ContactSummary[], on: boolean) => { pick.pick(cs.map(contactPerson), on); } : undefined;

  return (
    <main className={`list-page${beside ? " in-cvs" : " list-look"}`}>
      {!beside && (
        <ListHead title="Contacts" count={contacts && (views.total ?? contacts.length)} more={views.total === undefined && list.hasNextPage} what={["person", "people"]}>
          {searchBox}
          {filterPanel}
          {canCreate && !adding && <button type="button" className="add-btn" onClick={add}><PlusIcon />Add contact</button>}
        </ListHead>
      )}
      {/* At one place in both looks, so that what is written stays when the other is chosen. */}
      {adding && (
        <BroughtIntoView>
          <ContactForm
            contact={null}
            onDone={() => { setAdding(false); }}
            onSaved={(c) => { window.location.hash = `#/contacts/${c.id}`; }}
          />
        </BroughtIntoView>
      )}
      {writing && <BroughtIntoView><SeparateEmail people={writing.to} onClose={() => { setWriting(null); if (writing.chosen) pick.clear(); }} /></BroughtIntoView>}
      {reach.dialog}
      {(beside || kept.unsaved) && (
        <ContactsBeside kept={kept} shown={beside} permissions={permissions} empty={empty}
          found={{ key: JSON.stringify([typed, filters, folder, owners, sorting.sort]), items, waiting: !contacts && !list.error, failed: list.isError, hasMore: list.hasNextPage, loadingMore: list.isFetchingNextPage, nextOf: () => { void list.fetchNextPage(); } }}
          chosen={pick.ids} onChoose={choose && ((c, on) => { choose([c], on); })}
          onEmail={canEmail ? (c) => { setWriting({ to: [contactPerson(c).person], chosen: false }); } : undefined} writing={writing !== null}
          chosenBar={canPick && !writing && pick.picked.size > 0 ? (
            <ChosenBeside count={pick.picked.size} onClear={pick.clear} shown={shownRows}>
              {emailChosen && <button type="button" className="cvs-do" disabled={pick.picked.size > EMAIL_MAX} title="Email each of them separately" onClick={emailChosen}><MailManyIcon />Email each</button>}
              {folders.actions([...pick.ids], FOLDER_LOOK)}
              {emailChosen && pick.picked.size > EMAIL_MAX && <span className="cvs-do-says">At most {EMAIL_MAX} at a time to email.</span>}
            </ChosenBeside>
          ) : null}
          head={beside && (
            <BesideHead title="Contacts" looks={looks} search={<>{searchBox}{filterPanel}</>} views={views} folders={folders} all="All contacts"
              add={canCreate && !adding && <button type="button" className="cvs-add" aria-label="Add contact" title="Add contact" onClick={add}><PlusIcon /></button>}
              more={[{ label: "Possible duplicates", href: "#/contacts/duplicates" }]} onExport={canExport ? exportAs : undefined}>
              {howItWent}
            </BesideHead>
          )} />
      )}
      {!beside && howItWent}
      {!beside && (
        <WithFolders view={folders} above={<ViewChips views={views} tools={<>
          <a className="dupes-link" href="#/contacts/duplicates">Possible duplicates</a>
          <FoldersButton view={folders} />
          <ListColumnPicker columns={columns} labels={CONTACT_COLUMN_LABELS} />
          {canExport && <ExportButton icon what="contacts" run={exportAs} />}
          {looks}
        </>} />}>
          {contacts && (
            <>
              <span className="visually-hidden" role="status">
                {contacts.length}{list.hasNextPage ? "+" : ""} contact{contacts.length === 1 ? "" : "s"}{list.hasNextPage ? ", more below" : ""}
              </span>
              <ContactTable contacts={contacts} showCompany columns={columns} sort={sorting.sort}
                onSort={(s) => { sorting.set(s as Schemas["ContactSort"]); }} empty={empty}
                picked={pick.ids} onPick={choose} onClearPicked={pick.clear}
                dragName={(id) => folders.drag(id, pick.ids)} inFolders={folders.hasFolders ? inFolders : undefined}
                acts={(c) => reach.ways({ id: c.id, name: c.fullName, email: c.email, calls: contactCalls(c, canCall) })} />
              <ListFoot shown={contacts.length} more={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => { void list.fetchNextPage(); }} />
              {canPick && !writing && (
                <div className="pick-float">
                  <PickBar count={pick.picked.size} onEmail={emailChosen} onClear={pick.clear} shown={shownRows}>
                    {folders.actions([...pick.ids])}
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
