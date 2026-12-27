// "Call": someone's numbers to ring, and the pages to write the call down on.
import type { ReactNode } from "react";

import type { ContactSummary, Permission, Schemas } from "../api/client";
import { Menu } from "./Menu";

/** Someone's numbers, and the pages to write a call with them down on. */
export type Calls = { numbers: (string | null | undefined)[]; pages: { label: string; href: string }[] };

/** Left out when there is no number to ring and no page they may write a call on. */
export function CallMenu({ numbers, pages, className, label, ariaLabel }: Calls & { className: string; label: ReactNode; ariaLabel?: string }) {
  const known = [...new Set(numbers.filter((n): n is string => !!n))];
  if (known.length === 0 && pages.length === 0) return null;
  return (
    <Menu className={className} label={label} ariaLabel={ariaLabel}>
      {(close) => (
        <>
          {known.map((n) => <a key={n} className="menu-link" href={`tel:${n.replace(/[^+\d]/g, "")}`} onClick={close}>Ring {n}</a>)}
          {pages.map((p) => <a key={p.href} className="menu-link" href={p.href} onClick={close}>{p.label}</a>)}
        </>
      )}
    </Menu>
  );
}

/** A candidate's numbers, and the calls that can be written down on them. */
export function candidateCalls(c: Schemas["CandidateSummary"], permissions: readonly Permission[]): Calls {
  const page = `#/candidates/${c.id}`;
  const canCall = permissions.includes("candidates:update"), canNote = canCall && permissions.includes("notes:create");
  return {
    numbers: [c.phone, c.altPhone],
    pages: [
      ...(canCall ? [{ label: "Screening call", href: `${page}/screening` }] : []),
      ...(canNote ? [
        { label: "Update call", href: `${page}/update-call` },
        { label: "Internal interview", href: `${page}/internal-interview` },
        { label: "Reference check", href: `${page}/reference-check` },
      ] : []),
    ],
  };
}

/** A contact's numbers, and the calls and meetings that can be written down on them. */
export function contactCalls(c: ContactSummary, canNote: boolean): Calls {
  const page = `#/contacts/${c.id}/calls`;
  return {
    numbers: [c.mobile, c.phone],
    pages: canNote ? [
      { label: "BD call", href: `${page}/bd` },
      { label: "Update call", href: `${page}/update` },
      { label: "Meeting", href: `${page}/meeting` },
    ] : [],
  };
}
