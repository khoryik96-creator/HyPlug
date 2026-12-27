import type React from "react";
import { useRef } from "react";
import { StaleTag } from "./StaleTag";

import type { ContactSummary } from "../api/client";
import { formatWhen, linkedinDates, timeAgo } from "../labels";
import { ColourDisc, initials } from "./ColourDisc";
import { chipStyle } from "./companyCategory";
import { roleColor, roleLabel } from "./contactRole";
import { EmailCheckBadge } from "./EmailCheckBadge";
import { InFolders } from "./folders/FolderView";
import { MailboxBadge } from "./MailboxBadge";
import { useRowPicking } from "./useRowPicking";
import { PinnedScroll } from "./StickyScrollbar";
import { type ListColumns, ListSortHeader, useListColumns } from "./listColumns";
import { useColumnMove } from "./useColumnMove";
import { useColumnWidths } from "./useColumnWidths";
import { useFieldSettings } from "./useFieldSettings";

/** What LinkedIn showed of a contact's time at the company, under their status. */
function LinkedinNote({ e }: { e: NonNullable<ContactSummary["linkedinEmployment"]> }) {
  const text = (e.current === null ? "LinkedIn: unclear" : e.current ? `LinkedIn: since ${linkedinDates(e.joined)}` : `LinkedIn: left ${linkedinDates(e.left)}`)
    + (e.matchedByName && e.current !== null ? " (by the company's name, not acted on)" : "");
  return <span className="muted small linkedin-note" title={`Checked ${formatWhen(e.checkedAt)}`}>{text} · {timeAgo(e.checkedAt)}</span>;
}

type FieldSettings = ReturnType<typeof useFieldSettings>;

/** The columns after the name, in the order they come: their heading and cell. */
const CELLS = {
  role: { label: "Role", cell: (c: ContactSummary, fs: FieldSettings) => (
    <span className="category-chip" style={chipStyle(roleColor(fs, c.role))}>{roleLabel(fs, c.role)}</span>
  ) },
  status: { label: "Status", cell: (c: ContactSummary) => (
    <>
      {c.status === "left" ? <span className="status-chip left">Has left</span> : <span className="status-chip">Works there</span>}
      {c.linkedinEmployment && <LinkedinNote e={c.linkedinEmployment} />}
    </>
  ) },
  title: { label: "Job title", cell: (c: ContactSummary) => c.title },
  company: { label: "Company", cell: (c: ContactSummary) => <a href={`#/companies/${c.companyId}`}>{c.companyName}</a> },
  email: { label: "Email", cell: (c: ContactSummary) => (
    <>
      {c.email}{" "}
      {/* A mailbox answer says more than the quick check of the address. */}
      {c.mailboxStatus ? <MailboxBadge check={c.mailboxStatus} /> : <EmailCheckBadge check={c.emailCheckStatus} />}
      {c.mailboxCheckedAt && c.mailboxStatus !== "checking" && (
        <span className="muted small freshness" title={`Mail server asked ${formatWhen(c.mailboxCheckedAt)}`}> {timeAgo(c.mailboxCheckedAt)}</span>
      )}
    </>
  ) },
  phone: { label: "Phone", cell: (c: ContactSummary) => c.mobile ?? c.phone },
  owner: { label: "Owner", cell: (c: ContactSummary) => (c.ownerId ? c.ownerName ?? "Someone who left" : <span className="muted">Nobody</span>) },
};
type Cell = keyof typeof CELLS;
/** The columns' names, for Columns. */
export const CONTACT_COLUMN_LABELS = Object.fromEntries(Object.entries(CELLS).map(([k, v]) => [k, v.label])) as Record<Cell, string>;
/** The columns the list sorts by (ContactSort), the name too. */
const SORTED_BY = new Set<string>(["name", "role", "status", "title", "email"]);

/** A contact table's columns: the contacts list's (with Company), or a company's contacts' (without). */
export function useContactColumns(showCompany: boolean): ListColumns<Cell> {
  return useListColumns<Cell>(showCompany ? "contacts" : "company-contacts", (Object.keys(CELLS) as Cell[]).filter((k) => showCompany || k !== "company"));
}

/** Contacts in a table, linking to each contact (and their company, if shown). */
export function ContactTable({ contacts, showCompany = false, empty, picked, onPick, onClearPicked, dragName, inFolders, columns: chosen, sort = "newest", onSort }: {
  contacts: ContactSummary[];
  showCompany?: boolean;
  /** The columns shown, when the page chooses them (Columns beside the list); else its own. */
  columns?: ListColumns<Cell>;
  /** The list's order and, given, sorting it by a column's heading. */
  sort?: string; onSort?: (s: string) => void;
  empty: string;
  /** Chosen, to email each separately (with onPick, clicking a row chooses it). */
  picked?: Set<string>;
  onPick?: (contacts: ContactSummary[], on: boolean) => void;
  /** Unchooses every contact chosen (Esc), also those not shown now. */
  onClearPicked?: () => void;
  /** Lets a contact's name be dragged onto a folder. */
  dragName?: (id: string) => React.HTMLAttributes<HTMLElement> | undefined;
  /** With it, an "In folders" column. */
  inFolders?: (id: string) => string[];
}) {
  const picking = useRowPicking({
    ids: contacts.map((c) => c.id), chosen: picked ?? new Set<string>(), enabled: !!onPick,
    set: (ids, on) => { onPick?.(contacts.filter((c) => ids.includes(c.id)), on); },
    clear: () => { if (onClearPicked) onClearPicked(); else onPick?.(contacts.filter((c) => picked?.has(c.id)), false); },
  });
  const fs = useFieldSettings();
  const table = showCompany ? "contacts" : "company-contacts";
  // After the name, the columns are in the order the person dragged them into, less those they hid.
  const own = useContactColumns(showCompany);
  const columns = chosen ?? own;
  const tableRef = useRef<HTMLTableElement>(null);
  const moveColumn = useColumnMove(tableRef, columns.shown, columns.move);
  const widths = useColumnWidths(table, ["name", ...columns.shown, ...(inFolders ? ["folders"] : [])], tableRef);
  return (
    <>
    {(widths.set || columns.orderChanged) && (
      <div className="widths-reset">
        {columns.orderChanged && <button type="button" className="link small" onClick={columns.resetOrder}>Reset column order</button>}
        {widths.set && <button type="button" className="link small" onClick={widths.reset}>Reset column widths</button>}
      </div>
    )}
    <PinnedScroll>
    <table ref={tableRef} {...picking.tableProps} className={`contacts-table${onPick ? " pick-table" : ""}${widths.set ? " sized" : ""}`} style={widths.tableStyle}>
      <thead>
        <tr>
          <ListSortHeader column="name" label="Name" sort={sort} sortable={!!onSort} onSort={(s) => { onSort?.(s); }} widths={widths} />
          {columns.shown.map((k) => <ListSortHeader key={k} column={k} label={CELLS[k].label} sort={sort} sortable={!!onSort && SORTED_BY.has(k)}
            onSort={(s) => { onSort?.(s); }} widths={widths} move={moveColumn.props(k)} />)}
          {inFolders && <th {...widths.head("folders", "In folders")}>In folders{widths.handle("folders", "In folders")}</th>}
        </tr>
      </thead>
      <tbody>
        {contacts.map((c) => {
          const pickProps = onPick ? picking.rowProps(c.id) : undefined;
          const bounces = c.mailboxStatus === "invalid";
          return (
          <tr key={c.id} {...pickProps} className={[pickProps?.className, bounces ? "bounces" : ""].filter(Boolean).join(" ") || undefined}>
            <td {...dragName?.(c.id)}>
              {/* Their initials in their role's colour (HR, Hiring manager...), as a candidate's in their status's. */}
              <span className="wa-who">
                <ColourDisc letters={initials(c.fullName)} color={roleColor(fs, c.role)} said={`Role: ${roleLabel(fs, c.role)}`} />
                <span><a href={`#/contacts/${c.id}`}>{c.fullName}</a> <StaleTag touchedAt={c.touchedAt} /></span>
              </span>
              {onPick && picked?.has(c.id) && <span className="visually-hidden"> (chosen)</span>}
            </td>
            {columns.shown.map((k) => <td key={k}>{CELLS[k].cell(c, fs)}</td>)}
            {inFolders && <td className="col-folders"><InFolders names={inFolders(c.id)} /></td>}
          </tr>
          );
        })}
        {contacts.length === 0 && (
          <tr><td colSpan={columns.shown.length + (inFolders ? 2 : 1)} className="muted">{empty}</td></tr>
        )}
      </tbody>
    </table>
    </PinnedScroll>
    </>
  );
}
