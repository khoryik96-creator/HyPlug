// The top of a list with something open beside it: the page's name with its two
// looks and adding one, the search with its filters, its views, and where it
// looks (a folder), with the rest behind "⋯".
import type { ReactNode } from "react";

import { MoreIcon } from "../../ActionIcons";
import { ErrorMessage } from "../../ErrorMessage";
import { type ExportFormat, useExport } from "../../ExportButton";
import type { FolderView } from "../../folders/FolderView";
import { Menu } from "../../Menu";
import type { ListViews } from "../views/useListViews";
import { ViewsBeside } from "../views/ViewChips";

export function BesideHead({ title, looks, add, says, search, views, folders, all, where, more, moreSays = "More for this list", onExport, children }: {
  title: string;
  /** The switch between the page's two looks. */
  looks: ReactNode;
  /** The button that adds one (class cvs-add). */
  add: ReactNode;
  /** Under those: what went wrong with it. */
  says?: ReactNode;
  /** The search box and its filters' button. */
  search: ReactNode;
  /** The list's views, ready-made and saved. */
  views: ListViews;
  folders: FolderView;
  /** No folder: "All candidates". */
  all: string;
  /** Beside the folder: how it searches. */
  where?: ReactNode;
  /** Pages behind "⋯". */
  more: { label: string; href: string }[];
  moreSays?: string;
  /** Left out for who may not. */
  onExport?: (format: ExportFormat) => Promise<void>;
  /** The filters on, and how the search went. */
  children: ReactNode;
}) {
  const inFolders = folders.on && (folders.list?.length ?? 0) > 0;
  const dots = (more.length > 0 || onExport !== undefined) && <More links={more} says={moreSays} onExport={onExport} />;
  const row = inFolders || where !== undefined;
  return (
    <div className="cvs-head">
      <div className="cvs-title"><h2>{title}</h2>{looks}{add}</div>
      {says}
      <div className="cvs-search">{search}{!row && dots}</div>
      <ViewsBeside views={views} />
      {row && (
        <div className="cvs-where">
          {inFolders && (
            <select aria-label="Folder" className={folders.filter ? "on" : undefined} value={folders.filter ?? ""} onChange={(e) => { folders.open(e.target.value || null); }}>
              <option value="">{all}</option>
              {folders.list?.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.itemCount})</option>)}
            </select>
          )}
          {where}
          {dots}
        </div>
      )}
      {children}
    </div>
  );
}

function More({ links, says, onExport }: { links: { label: string; href: string }[]; says: string; onExport?: (format: ExportFormat) => Promise<void> }) {
  const { go, busy, error } = useExport((format) => onExport?.(format) ?? Promise.resolve());
  return (
    <>
      <Menu className="cvs-dots" ariaLabel={says} label={<MoreIcon />}>
        {(close) => (
          <>
            {links.map((l) => <a key={l.href} href={l.href} onClick={close}>{l.label}</a>)}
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
