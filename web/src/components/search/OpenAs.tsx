// The two looks of the Candidates page: the table (a name opens their
// profile), or the CVs, each read beside the list.
import { useState } from "react";

import { TwoViews } from "../list/TwoViews";

export type OpenAs = "profile" | "resume";

// Kept on this device (a convenience only).
const KEY = "hiringplug.candidates.openAs";

function read(): OpenAs {
  try { return window.localStorage.getItem(KEY) === "resume" ? "resume" : "profile"; } catch { return "profile"; }
}

export function useOpenAs(): [OpenAs, (v: OpenAs) => void] {
  const [mode, setMode] = useState<OpenAs>(read);
  const choose = (v: OpenAs) => {
    setMode(v);
    try { window.localStorage.setItem(KEY, v); } catch { /* only a convenience */ }
  };
  return [mode, choose];
}

/** "[Table] [CVs]". */
export function OpenAsSwitch({ value, onChange }: { value: OpenAs; onChange: (v: OpenAs) => void }) {
  return (
    <TwoViews label="How candidates are shown" value={value} onChange={onChange} options={[
      { id: "profile", label: "Table", icon: <TableIcon />, title: "Table: every column at a glance; a name opens their profile" },
      { id: "resume", label: "CVs", icon: <PageIcon />, title: "CVs: press a name and read their CV beside the list" },
    ]} />
  );
}

const TableIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
);
const PageIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 1.8h5.5L12.5 5v9.2H4z" /><path d="M6.2 8h4M6.2 10.5h4M6.2 5.5h2" /></svg>
);
