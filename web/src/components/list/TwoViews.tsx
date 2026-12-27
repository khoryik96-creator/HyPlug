// One list in two looks (a table, or what is open beside the list: a CV on the
// Candidates page, the details on the others), chosen by two words side by
// side: the one shown is white.
import type { ReactNode } from "react";

import "./two-views.css";

export const TableIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
);

export function TwoViews<T extends string>({ label, value, onChange, options, small = false }: {
  /** What is chosen, read out: "How candidates are shown". */
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly { id: T; label: string; icon: ReactNode; title: string }[];
  small?: boolean;
}) {
  return (
    <span className={small ? "two-views small" : "two-views"} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} title={o.title} onClick={() => { onChange(o.id); }}>{o.icon}{o.label}</button>
      ))}
    </span>
  );
}
