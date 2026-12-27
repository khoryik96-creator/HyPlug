// The two looks of the Contacts and the Companies page: the table, or the
// list with the details of the one open beside it.
import { useState } from "react";

import { TableIcon, TwoViews } from "../TwoViews";

export type Look = "table" | "details";

// Kept on this device, for each list (a convenience only).
const keyOf = (list: string) => `hiringplug.${list}.look`;

function read(list: string): Look {
  try { return window.localStorage.getItem(keyOf(list)) === "details" ? "details" : "table"; } catch { return "table"; }
}

export function useLook(list: "contacts" | "companies"): [Look, (look: Look) => void] {
  const [look, setLook] = useState<Look>(() => read(list));
  return [look, (v) => {
    setLook(v);
    try { window.localStorage.setItem(keyOf(list), v); } catch { /* only a convenience */ }
  }];
}

/** "[Table] [Details]". */
export function LookSwitch({ list, value, onChange }: { list: "contacts" | "companies"; value: Look; onChange: (look: Look) => void }) {
  return (
    <TwoViews label={`How ${list} are shown`} value={value} onChange={onChange} options={[
      { id: "table", label: "Table", icon: <TableIcon />, title: "Table: every column at a glance; a name opens its page" },
      { id: "details", label: "Details", icon: <DetailsIcon />, title: "Details: press a name and see everything on it beside the list" },
    ]} />
  );
}

const DetailsIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M2 2.8h12v10.4H2zM6.4 2.8v10.4" /><path d="M9 6h2.8M9 9h2.8" strokeLinecap="round" /></svg>
);
