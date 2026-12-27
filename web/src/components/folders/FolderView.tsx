// What a list page needs for folders: the open folder (kept on this device),
// the folders' tabs over the list, and for the chosen rows "Add to folder"
// and "Remove from this folder".
import { type ReactNode, useEffect, useRef, useState } from "react";

import { hashParam } from "../../hashQuery";
import { ErrorMessage } from "../ErrorMessage";
import { AddToFolder } from "./AddToFolder";
import { FolderHead } from "./FolderHead";
import { FolderIcon, FolderPanel } from "./FolderPanel";
import { carriesRows, dragRows, type Folder, type FolderKind, keepOpenFolder, keepTabsShown, MAX_AT_ONCE, plural, readOpenFolder, readTabsShown, useFolderChanges, useFolderList, useMemberships } from "./useFolders";

export interface FolderView {
  /** The person may use folders. */
  on: boolean;
  kind: FolderKind;
  /** The open folder's id, to filter the list (undefined: everything). */
  filter: string | undefined;
  /** False while a remembered folder is being looked up (the list waits). */
  ready: boolean;
  /** Folder id → its name. */
  names: ReadonlyMap<string, string>;
  /** The folders there are (undefined while they load), for a list that names them its own way. */
  list: Folder[] | undefined;
  /** Opens a folder (null: everything). */
  open: (id: string | null) => void;
  /** Whether to show an "In folders" column (the person has folders). */
  hasFolders: boolean;
  /** Lets a row be dragged onto a folder: the chosen rows when it is one, else that row. */
  drag: (id: string, chosen: ReadonlySet<string>) => ReturnType<typeof dragRows> | undefined;
  /** The folders' tabs. */
  panel: ReactNode;
  /** The tabs are in sight: asked for, a folder is open, or rows are being dragged. */
  tabsShown: boolean;
  /** Shows the tabs, or puts them away (and the open folder with them). */
  flipTabs: () => void;
  head: ReactNode;
  /** The PickBar's folder buttons for the chosen rows; look: as the bar beside a CV has them. */
  actions: (chosen: string[], look?: { className: string; add: ReactNode; take: ReactNode }) => ReactNode;
}

/**
 * The folders of a list. `unchoose` clears the chosen rows: after they are
 * taken out of the open folder, and when another folder opens (they are no
 * longer shown).
 */
export function useFolderView(kind: FolderKind, on: boolean, meId: string, unchoose: () => void): FolderView {
  const list = useFolderList(kind, on);
  // A folder given in the address (Bola's Open folder, 1.250.0); none for a search given there (Bola's
  // Open in search: of everyone); else the one opened last on this device.
  const [open, setOpenState] = useState<string | null>(() => (on ? fromAddress() ?? readOpenFolder(kind) : null));
  const setOpen = (id: string | null) => {
    if (id !== open) unchoose();
    setOpenState(id);
    keepOpenFolder(kind, id);
  };
  // Given again while already on the page (the route stays, so it is not read anew).
  const follow = useRef(setOpen);
  useEffect(() => { follow.current = setOpen; });
  useEffect(() => {
    if (!on) return;
    const given = () => { const id = fromAddress(); if (id !== undefined) follow.current(id); };
    window.addEventListener("hashchange", given);
    return () => { window.removeEventListener("hashchange", given); };
  }, [on]);
  const folder = open ? list.data?.find((f) => f.id === open) : undefined;
  // A folder deleted, or no longer shared with them: the list shows everything
  // (folder is undefined), and this device forgets it.
  const gone = open !== null && list.data !== undefined && !folder;
  useEffect(() => { if (gone) keepOpenFolder(kind, null); }, [gone, kind]);
  const hasFolders = (list.data?.length ?? 0) > 0;
  const change = useFolderChanges(kind);
  const [tabs, setTabs] = useState(() => readTabsShown(kind));
  const dragged = useRowsDragged(on, () => { setTabs(true); });
  const keepTabs = (shown: boolean) => { setTabs(shown); keepTabsShown(kind, shown); };
  const names = new Map(list.data?.map((f) => [f.id, f.name]));

  return {
    on, kind, hasFolders,
    filter: folder?.id,
    ready: !on || open === null || list.data !== undefined || list.isError,
    names,
    list: list.data,
    open: setOpen,
    drag: (id, chosen) => (on ? dragRows(() => (chosen.has(id) ? [...chosen] : [id])) : undefined),
    panel: on && <FolderPanel kind={kind} folders={list.data} open={folder?.id ?? null} onOpen={setOpen} error={list.error} />,
    tabsShown: tabs || folder !== undefined || dragged,
    flipTabs: () => {
      const hide = tabs || folder !== undefined;
      keepTabs(!hide);
      if (hide && folder) setOpen(null);
    },
    head: on && folder && <FolderHead key={folder.id} kind={kind} folder={folder} meId={meId} onGone={() => { setOpen(null); }} />,
    actions: (chosen, look) => on && (chosen.length > MAX_AT_ONCE ? <span className="warning small">At most {MAX_AT_ONCE} at a time for folders.</span> : (
      <>
        <AddToFolder kind={kind} ids={chosen} look={look && { className: look.className, label: look.add }} onTakenOut={(id) => { if (id === folder?.id) unchoose(); }} />
        {folder && (
          <button type="button" className={look?.className} disabled={change.take.isPending} title={`Takes them out of this folder only: the ${plural(kind)} themselves stay as they are`}
            onClick={() => { change.take.mutate({ folderId: folder.id, itemIds: chosen }, { onSuccess: unchoose }); }}>{look?.take ?? "Remove from this folder"}</button>
        )}
        <ErrorMessage error={change.take.error} />
      </>
    )),
  };
}

/** For the rows shown: the names of the folders each is in (for an "In folders" column). */
export function useInFolders(view: FolderView, ids: string[]): (id: string) => string[] {
  const member = useMemberships(view.kind, ids, view.on && view.hasFolders);
  return (id) => (member.data.get(id) ?? []).map((f) => view.names.get(f) ?? "").filter(Boolean);
}

/** The folders a record is in, in a list's "In folders" column. */
export function InFolders({ names }: { names: string[] }) {
  return <span className="in-folders">{names.join(", ")}</span>;
}

/**
 * The list under its folder tabs (or the list alone, without folders). With `above`, the row over it with the
 * list's tools, the tabs show when asked for there (FoldersButton).
 */
export function WithFolders({ view, above, children }: { view: FolderView; above?: ReactNode; children: ReactNode }) {
  if (!view.on) return <>{above}{children}</>;
  return (
    <div className="with-folders">
      {above}
      {(above === undefined || view.tabsShown) && view.panel}
      <div className="folder-main">
        {view.head}
        {children}
      </div>
    </div>
  );
}

/** Among a list's tools: shows the folders over it, or puts them away. */
export function FoldersButton({ view }: { view: FolderView }) {
  if (!view.on) return null;
  return (
    <button type="button" className="tool-btn" aria-label={view.tabsShown ? "Hide folders" : "Folders"} aria-expanded={view.tabsShown} onClick={view.flipTabs}
      title={!view.tabsShown ? "Show your folders" : view.filter ? "Close this folder and put the folders away" : "Put the folders away"}>
      <FolderIcon shared={false} />
    </button>
  );
}

/**
 * Whether the list's rows are being dragged: the folders come in sight to take them. Once some are put in
 * a folder there (`onPut`) the tabs stay, to say so.
 */
function useRowsDragged(on: boolean, onPut: () => void): boolean {
  const [dragged, setDragged] = useState(false);
  const put = useRef(onPut);
  useEffect(() => { put.current = onPut; });
  useEffect(() => {
    if (!on) return;
    let soon = 0;
    // A moment later: a page that changes as a drag starts ends it (Chrome).
    const start = (e: DragEvent) => { if (carriesRows(e)) soon = window.setTimeout(() => { setDragged(true); }, 0); };
    const end = () => { window.clearTimeout(soon); setDragged(false); };
    const drop = (e: DragEvent) => {
      if (carriesRows(e) && e.target instanceof Element && e.target.closest(".folder-tabs")) put.current();
      end();
    };
    document.addEventListener("dragstart", start);
    document.addEventListener("dragend", end);
    document.addEventListener("drop", drop);
    return () => {
      window.clearTimeout(soon);
      document.removeEventListener("dragstart", start);
      document.removeEventListener("dragend", end);
      document.removeEventListener("drop", drop);
    };
  }, [on]);
  return dragged;
}

/**
 * The folder the page address gives ("#/candidates?folder=fld_…"); null (none
 * open) when it gives a search ("?boolean=…"); undefined when it gives neither.
 */
function fromAddress(): string | null | undefined {
  const id = hashParam("folder");
  if (/^fld_[0-9a-z]{26}$/.test(id)) return id;
  return hashParam("boolean") || hashParam("location") ? null : undefined;
}
