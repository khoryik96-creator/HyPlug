import type React from "react";
import { useRef } from "react";

import type { ContactSummary } from "../api/client";
import { formatWhen, linkedinDates, timeAgo } from "../labels";
import { ColourDisc, initials } from "./ColourDisc";
import { chipStyle } from "./companyCategory";
import { roleColor, roleLabel } from "./contactRole";
import { EmailCheckBadge } from "./EmailCheckBadge";
import { InFolders } from "./folders/FolderView";
import { ACTS, ActsCell, ActsHead, AllTick, CompanyTile, LastContactCell, RowTick, Two } from "./list/Cells";
import { type ById, type CompanyFacts, type LastContact, useCompanyFacts, useLastContacts } from "./list/useByIds";
import { type ListColumns, ListSortHeader, useListColumns } from "./listColumns";
import { MailboxBadge } from "./MailboxBadge";
import { StaleTag } from "./StaleTag";
import { PinnedScroll } from "./StickyScrollbar";
import { useCan } from "./useCan";
import { useColumnMove } from "./useColumnMove";
import { useColumnWidths } from "./useColumnWidths";
import { useFieldSettings } from "./useFieldSettings";
import { useRowPicking } from "./useRowPicking";

/** What LinkedIn showed of a contact's time at the company, under their status. */
function LinkedinNote({ e }: { e: NonNullable<ContactSummary["linkedinEmployment"]> }) {
  const text = (e.current === null ? "LinkedIn: unclear" : e.current ? `LinkedIn: since ${linkedinDates(e.joined)}` : `LinkedIn: left ${linkedinDates(e.left)}`)
    + (e.matchedByName && e.current !== null ? " (by the company's name, not acted on)" : "");
  return <span className="muted small linkedin-note" title={`Checked ${formatWhen(e.checkedAt)}`}>{text} · {timeAgo(e.checkedAt)}</span>;
}

/** What a cell needs besides the contact. */
type Look = {
  fs: ReturnType<typeof useFieldSettings>;
  last: ById<LastContact>;
  /** How things stand with their company. */
  company: ById<CompanyFacts>;
  /** The columns shown: what one of them says is not said again elsewhere. */
  shown: readonly Cell[];
};

const phoneOf = (c: ContactSummary) => c.mobile ?? c.phone;
/** "3 open jobs"; nothing while it is not known or may not be seen. */
const openJobs = (f: CompanyFacts | null | undefined) => f?.openJobs && (f.openJobs.count === 0 ? "No open job" : `${String(f.openJobs.count)} open job${f.openJobs.count === 1 ? "" : "s"}`);

/** Their address with what is known of its mailbox; with their phone, that it exists is a tick beside it. */
function EmailCell({ c, withPhone }: { c: ContactSummary; withPhone: boolean }) {
  const asked = c.mailboxCheckedAt ? `Mail server asked ${formatWhen(c.mailboxCheckedAt)}` : undefined;
  if (withPhone && c.mailboxStatus === "accepted") {
    return <Two under={phoneOf(c)}>{c.email}{"\u00a0"}<span className="mail-ok" role="img" aria-label="Mailbox exists" title={["Mailbox exists", asked].filter(Boolean).join(". ")}>✓</span></Two>;
  }
  return (
    <>
      <Two under={withPhone && phoneOf(c)}>{c.email}</Two>{" "}
      {/* A mailbox answer says more than the quick check of the address. */}
      {c.mailboxStatus ? <MailboxBadge check={c.mailboxStatus} /> : <EmailCheckBadge check={c.emailCheckStatus} />}
      {c.mailboxCheckedAt && c.mailboxStatus !== "checking" && (
        <span className="muted small freshness" title={asked}> {timeAgo(c.mailboxCheckedAt)}</span>
      )}
    </>
  );
}

/** The columns after the name, in the order they come: their heading and cell. */
const CELLS = {
  company: { label: "Company", cell: (c: ContactSummary, { company }: Look) => (
    <span className="co-cell"><CompanyTile name={c.companyName} /><Two under={openJobs(company(c.companyId))}><a href={`#/companies/${c.companyId}`}>{c.companyName}</a></Two></span>
  ) },
  role: { label: "Role", cell: (c: ContactSummary, { fs }: Look) => (
    <span className="category-chip" style={chipStyle(roleColor(fs, c.role))}>{roleLabel(fs, c.role)}</span>
  ) },
  status: { label: "Status", cell: (c: ContactSummary) => (
    <>
      {c.status === "left" ? <span className="status-chip left">Has left</span> : <span className="status-chip">Works there</span>}
      {c.linkedinEmployment && <LinkedinNote e={c.linkedinEmployment} />}
    </>
  ) },
  title: { label: "Job title", cell: (c: ContactSummary) => c.title },
  email: { label: "Email", cell: (c: ContactSummary, { shown }: Look) => <EmailCell c={c} withPhone={!shown.includes("phone")} /> },
  phone: { label: "Phone", cell: (c: ContactSummary) => phoneOf(c) },
  owner: { label: "Owner", cell: (c: ContactSummary) => (c.ownerId ? c.ownerName ?? "Someone who left" : <span className="muted">Nobody</span>) },
  lastContact: { label: "Last contact", cell: (c: ContactSummary, { last }: Look) => <LastContactCell last={last(c.id)} /> },
};
type Cell = "company" | "role" | "status" | "title" | "email" | "phone" | "owner" | "lastContact";
/** The contacts list's columns; its last four are off until ticked: a name says the title and who left, an email the phone. */
const LISTED: Cell[] = ["company", "role", "email", "lastContact", "title", "status", "phone", "owner"], OFF: Cell[] = ["title", "status", "phone", "owner"];
/** A company's own contacts'. */
const OF_COMPANY: Cell[] = ["role", "status", "title", "email", "phone", "owner"];
/** The columns' names, for Columns. */
export const CONTACT_COLUMN_LABELS = Object.fromEntries(Object.entries(CELLS).map(([k, v]) => [k, v.label])) as Record<Cell, string>;
/** The columns the list sorts by (ContactSort), the name too. */
const SORTED_BY = new Set<string>(["name", "role", "status", "title", "email"]);

/** A contact table's columns: the contacts list's (with Company), or a company's contacts' (without). */
export function useContactColumns(showCompany: boolean): ListColumns<Cell> {
  const canReadNotes = useCan("notes:read"); // what a last contact is read from
  return useListColumns<Cell>(showCompany ? "contacts" : "company-contacts", showCompany ? LISTED.filter((k) => k !== "lastContact" || canReadNotes) : OF_COMPANY, showCompany ? OFF : []);
}

/** Contacts in a table, linking to each contact (and their company, if shown). */
export function ContactTable({ contacts, showCompany = false, empty, picked, onPick, onClearPicked, dragName, inFolders, columns: chosen, sort = "newest", onSort, acts }: {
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
  /** What can be done for one of them, at their row's end. */
  acts?: (contact: ContactSummary) => React.ReactNode;
}) {
  const ids = contacts.map((c) => c.id);
  const picking = useRowPicking({
    ids, chosen: picked ?? new Set<string>(), enabled: !!onPick,
    set: (some, on) => { onPick?.(contacts.filter((c) => some.includes(c.id)), on); },
    clear: () => { if (onClearPicked) onClearPicked(); else onPick?.(contacts.filter((c) => picked?.has(c.id)), false); },
  });
  const fs = useFieldSettings();
  const table = showCompany ? "contacts" : "company-contacts";
  // After the name, the columns are in the order the person dragged them into, less those they hid.
  const own = useContactColumns(showCompany);
  const columns = chosen ?? own;
  const look: Look = {
    fs, shown: columns.shown,
    last: useLastContacts("contact", ids, columns.shown.includes("lastContact")),
    company: useCompanyFacts(contacts.map((c) => c.companyId), columns.shown.includes("company")),
  };
  const tableRef = useRef<HTMLTableElement>(null);
  const moveColumn = useColumnMove(tableRef, columns.shown, columns.move);
  const widths = useColumnWidths(table, ["name", ...columns.shown, ...(inFolders ? ["folders"] : []), ...(acts ? [ACTS] : [])], tableRef);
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
          <ListSortHeader column="name" label="Name" sort={sort} sortable={!!onSort} onSort={(s) => { onSort?.(s); }} widths={widths}
            before={onPick && ids.length > 0 && <AllTick what="contacts" checked={ids.every((id) => picked?.has(id))} onChange={(on) => { onPick(contacts, on); }} />} />
          {columns.shown.map((k) => <ListSortHeader key={k} column={k} label={CELLS[k].label} sort={sort} sortable={!!onSort && SORTED_BY.has(k)}
            onSort={(s) => { onSort?.(s); }} widths={widths} move={moveColumn.props(k)} />)}
          {inFolders && <th {...widths.head("folders", "In folders")}>In folders{widths.handle("folders", "In folders")}</th>}
          {acts && <ActsHead widths={widths} />}
        </tr>
      </thead>
      <tbody>
        {contacts.map((c) => {
          const pickProps = onPick ? picking.rowProps(c.id) : undefined;
          const bounces = c.mailboxStatus === "invalid";
          return (
          <tr key={c.id} {...pickProps} className={[pickProps?.className, bounces ? "bounces" : ""].filter(Boolean).join(" ") || undefined}>
            <td className="name-cell" {...dragName?.(c.id)}>
              {/* Their initials in their role's colour (HR, Hiring manager...), as a candidate's in their status's. */}
              <span className="wa-who">
                {onPick && <RowTick name={c.fullName} {...picking.tickProps(c.id)} />}
                <ColourDisc letters={initials(c.fullName)} color={roleColor(fs, c.role)} said={`Role: ${roleLabel(fs, c.role)}`} />
                <span className="wa-name">
                  <span className="who-name"><a href={`#/contacts/${c.id}`}>{c.fullName}</a> {c.status === "left" && !columns.shown.includes("status") && <span className="status-chip left">Has left</span>} <StaleTag touchedAt={c.touchedAt} /></span>
                  {c.title && !columns.shown.includes("title") && <small className="who-under">{c.title}</small>}
                </span>
              </span>
            </td>
            {columns.shown.map((k) => <td key={k} className={`col-${k}`}>{CELLS[k].cell(c, look)}</td>)}
            {inFolders && <td className="col-folders"><InFolders names={inFolders(c.id)} /></td>}
            {acts && <ActsCell>{acts(c)}</ActsCell>}
          </tr>
          );
        })}
        {contacts.length === 0 && (
          <tr><td colSpan={columns.shown.length + 1 + (inFolders ? 1 : 0) + (acts ? 1 : 0)} className="muted">{empty}</td></tr>
        )}
      </tbody>
    </table>
    </PinnedScroll>
    </>
  );
}
