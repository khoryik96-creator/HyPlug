import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { contactsKey } from "../api/keys";
import { contactCalls } from "../components/CallMenu";
import { ExportButton } from "../components/ExportButton";
import { downloadExport } from "../api/files";
import { PlusIcon } from "../components/ActionIcons";
import { BroughtIntoView } from "../components/list/BroughtIntoView";
import { ListFoot, ListHead } from "../components/list/ListHead";
import { useReach } from "../components/list/useReach";
import { useCan } from "../components/useCan";
import { ContactForm } from "../components/ContactForm";
import { CONTACT_COLUMN_LABELS, ContactTable, useContactColumns } from "../components/ContactTable";
import { ListColumnPicker, onceEach, useListSort } from "../components/listColumns";
import { useDebounced } from "../components/useDebounced";
import { BooleanSearchBox, ListSearchError, looksBoolean } from "../components/search/BooleanSearchBox";
import { useFolderView, useInFolders, WithFolders } from "../components/folders/FolderView";
import { type Person, PickBar, SeparateEmail } from "../components/SeparateEmail";
import { contactPerson, usePicked } from "../components/usePicked";
import { useFieldSettings } from "../components/useFieldSettings";
import { hashParam } from "../hashQuery";
import { StaleCheck } from "../components/StaleTag";
import { OwnerFilter, useOwners, useOwnersChip } from "../components/OwnerFilter";
import { type FilterChip, FilterChips, FilterSelect, ListFilters } from "../components/search/ListFilters";

/** "" any role; NOT_SET those without one; otherwise a role's key. */
const NOT_SET = "-";

/** Search and add contacts across all companies; filter by role and whether they still work there. */
/** The columns the contacts list sorts by, each way (ContactSort). */
const CONTACT_SORTS: Schemas["ContactSort"][] = ["name", "name_desc", "role", "role_desc", "status", "status_desc", "title", "title_desc", "email", "email_desc"];

export function ContactList({ canCreate, canExport = false, canEmail = false, canFolders = false, meId = "" }: { canCreate: boolean; canExport?: boolean; canEmail?: boolean; canFolders?: boolean; meId?: string }) {
  const fs = useFieldSettings();
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const [role, setRole] = useState("");
  const [status, setStatus] = useState<Schemas["ContactStatus"] | "">("");
  const [stale, setStale] = useState(() => hashParam("stale") === "1"); // from the morning email's link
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
  const reach = useReach("contact", { onEmail: canEmail ? (to) => { setWriting({ to: [to], chosen: false }); } : undefined, writing: writing !== null });
  const typed = useDebounced(q, 350); // one search once typing pauses
  const columns = useContactColumns(true);
  const sorting = useListSort<Schemas["ContactSort"]>("contacts", CONTACT_SORTS);
  const sorted = sorting.sort !== "newest";
  const list = useInfiniteQuery({
    queryKey: [...contactsKey, typed, role, status, stale, folder, owners, sorting.sort],
    enabled: folders.ready,
    queryFn: async ({ pageParam }) => unwrap(await api.GET("/v1/contacts", { params: { query: {
      limit: 100,
      ...(typed.trim() ? { [looksBoolean(typed) ? "boolean" : "q"]: typed.trim() } : {}), // AND, OR, NOT…: a boolean search
      ...(role === NOT_SET ? { roleNotSet: true } : role ? { role } : {}),
      ...(status ? { status } : {}),
      ...(stale ? { stale } : {}),
      ...(folder ? { folder } : {}),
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
  const filtered = !!(q || role || status || stale || owners.length > 0);
  const inFolders = useInFolders(folders, contacts?.map((c) => c.id) ?? []);
  // The filters on, as chips under the search bar; their number is on the Filters button.
  const chips: FilterChip[] = [
    ...(role ? [{ label: role === NOT_SET ? "Role not set" : `Role: ${fs.label("contact_role", role)}`, clear: () => { setRole(""); } }] : []),
    ...(status ? [{ label: status === "left" ? "Has left" : "Still there", clear: () => { setStatus(""); } }] : []),
    ...(ownerChip ? [{ label: ownerChip, clear: () => { setOwners([]); } }] : []),
    ...(stale ? [{ label: "Not touched in a year", clear: () => { setStale(false); } }] : []),
  ];
  const clearAll = () => { setRole(""); setStatus(""); setOwners([]); setStale(false); };

  const exportAs = (format: string) => {
    const query = new URLSearchParams({ format });
    if (typed.trim()) query.set(looksBoolean(typed) ? "boolean" : "q", typed.trim());
    if (role === NOT_SET) query.set("roleNotSet", "true");
    else if (role) query.set("role", role);
    if (status) query.set("status", status);
    if (stale) query.set("stale", "true");
    if (folder) query.set("folder", folder);
    for (const o of owners) query.append("owner", o);
    return downloadExport(`/v1/contacts/export?${query.toString()}`);
  };

  return (
    <main className="list-page list-look">
      <ListHead title="Contacts" count={contacts?.length} more={list.hasNextPage} what={["person", "people"]}>
        <BooleanSearchBox value={q} onChange={setQ} label="Search contacts" placeholder="Name, title, email or phone" />
        <ListFilters wide on={chips.length} open={filtering} onOpen={setFiltering} onClearAll={clearAll}>
          <FilterSelect label="Role" value={role} onChange={setRole}>
            <option value="">All roles</option>
            {fs.options("contact_role").map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            <option value={NOT_SET}>Role not set</option>
          </FilterSelect>
          <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v as Schemas["ContactStatus"] | ""); }}>
            <option value="">Everyone</option>
            <option value="active">Still there</option>
            <option value="left">Has left</option>
          </FilterSelect>
          <OwnerFilter value={owners} onChange={setOwners} meId={meId} />
          <StaleCheck on={stale} onChange={setStale} />
        </ListFilters>
        {canCreate && !adding && <button type="button" className="add-btn" onClick={() => { setAdding(true); }}><PlusIcon />Add contact</button>}
      </ListHead>
      {adding && (
        <ContactForm
          contact={null}
          onDone={() => { setAdding(false); }}
          onSaved={(c) => { window.location.hash = `#/contacts/${c.id}`; }}
        />
      )}
      {!filtering && <FilterChips chips={chips} onClearAll={clearAll} />}
      <ListSearchError error={list.error} />
      {writing && <BroughtIntoView><SeparateEmail people={writing.to} onClose={() => { setWriting(null); if (writing.chosen) pick.clear(); }} /></BroughtIntoView>}
      {reach.dialog}
      <WithFolders view={folders} tools={<>
        <a className="dupes-link" href="#/contacts/duplicates">Possible duplicates</a>
        <ListColumnPicker columns={columns} labels={CONTACT_COLUMN_LABELS} />
        {canExport && <ExportButton icon what="contacts" run={exportAs} />}
      </>}>
      {contacts && (
        <>
          <span className="visually-hidden" role="status">
            {contacts.length}{list.hasNextPage ? "+" : ""} contact{contacts.length === 1 ? "" : "s"}{list.hasNextPage ? ", more below" : ""}
          </span>
          <ContactTable contacts={contacts} showCompany columns={columns} sort={sorting.sort}
            onSort={(s) => { sorting.set(s as Schemas["ContactSort"]); }}
            empty={filtered ? "No contacts match." : folder ? "Nothing in this folder yet: choose contacts under All contacts, then Add to folder (or drag them onto it)." : "No contacts yet."}
            picked={pick.ids} onPick={canPick ? (cs, on) => { pick.pick(cs.map(contactPerson), on); } : undefined} onClearPicked={pick.clear}
            dragName={(id) => folders.drag(id, pick.ids)} inFolders={folders.hasFolders ? inFolders : undefined}
            acts={(c) => reach.ways({ id: c.id, name: c.fullName, email: c.email, calls: contactCalls(c, canCall) })} />
          <ListFoot shown={contacts.length} more={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => { void list.fetchNextPage(); }} />
          {canPick && !writing && (
            <div className="pick-float">
              <PickBar count={pick.picked.size} onEmail={canEmail ? () => { setWriting({ to: pick.people, chosen: true }); } : undefined} onClear={pick.clear}
                shown={{ count: contacts.length, more: list.hasNextPage, all: contacts.length > 0 && contacts.every((c) => pick.ids.has(c.id)),
                  onAll: () => { pick.pick(contacts.map(contactPerson), true); } }}>
                {folders.actions([...pick.ids])}
              </PickBar>
            </div>
          )}
        </>
      )}
      </WithFolders>
    </main>
  );
}
