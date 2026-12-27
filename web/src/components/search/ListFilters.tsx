// A list's Filters: one funnel button inside the search bar, with how many
// filters are on, that opens a panel holding the list's filters; and the
// chosen ones as chips under the bar, to take off one by one. The company and
// contact lists' panel is this one; the candidates' is the advanced search
// (components/search/AdvancedSearch.tsx), opened by the same button.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

export type FilterChip = { label: string; clear: () => void };

export const FunnelIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M2 3h12l-4.6 5.6v4.2l-2.8 1.4V8.6z" /></svg>
);

/** The funnel button: lit while filters are on or its panel is open, with the number on. */
export function FiltersPill({ on, open, onClick, wide = false }: {
  on: number; open: boolean; onClick: () => void;
  /** With its word, as a button of its own beside the search. */
  wide?: boolean;
}) {
  return (
    <button type="button" className={`${wide ? "filters-btn" : "search-pill"}${on > 0 ? " on" : ""}`} aria-expanded={open} title="Filters"
      aria-label={`Filters${on > 0 ? `, ${String(on)} on` : ""}`} onClick={onClick}>
      <FunnelIcon />{wide && "Filters"}{on > 0 && <span className="badge">{on}</span>}
    </button>
  );
}

/**
 * The Filters button and its panel, which drops under it and stays on the
 * screen (a 16px gutter) on a phone. Choices apply at once. Escape, a click
 * elsewhere, Done or the button again closes it.
 */
export function ListFilters({ on, open, onOpen, onClearAll, wide, children }: {
  /** How many filters are on. */
  on: number;
  open: boolean;
  onOpen: (open: boolean) => void;
  onClearAll: () => void;
  /** Its button as one of its own beside the search (FiltersPill). */
  wide?: boolean;
  /** The filters. */
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number>();
  useLayoutEffect(() => {
    if (!open || !root.current || !panel.current) return;
    const gutter = 16;
    const at = root.current.getBoundingClientRect();
    const width = panel.current.offsetWidth;
    // Ending under the button's right edge; moved to stay on the screen.
    const want = Math.max(gutter, Math.min(at.right - width, window.innerWidth - gutter - width));
    setLeft(want - at.left);
    panel.current.querySelector<HTMLElement>("select, input, button")?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) onOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("pointerdown", away); };
  }, [open, onOpen]);
  const close = () => { onOpen(false); root.current?.querySelector("button")?.focus(); };
  return (
    <div className="list-filters" ref={root} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); } }}>
      <FiltersPill on={on} open={open} wide={wide} onClick={() => { onOpen(!open); }} />
      {open && (
        <div ref={panel} className="list-filters-panel" role="group" aria-label="Filters" style={left === undefined ? undefined : { left, right: "auto" }}>
          {children}
          <div className="list-filters-foot">
            {on > 0 && <button type="button" className="link small" onClick={onClearAll}>Clear all</button>}
            <button type="button" className="pill-btn" onClick={close}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A labelled dropdown in the Filters panel. */
export function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="power-search-field">
      <span className="multi-label" aria-hidden="true">{label}</span>
      <select aria-label={label} className={value ? "set" : undefined} value={value} onChange={(e) => { onChange(e.target.value); }}>{children}</select>
    </label>
  );
}

/** The filters on, under the search bar: each taken off with its ×, or all at once. */
export function FilterChips({ chips, onClearAll }: { chips: FilterChip[]; onClearAll: () => void }) {
  if (chips.length === 0) return null;
  return (
    <div className="active-filters" aria-label="Search filters">
      {chips.map((c) => (
        <span key={c.label} className="filter-chip">
          {c.label}
          <button type="button" aria-label={`Remove ${c.label}`} onClick={c.clear}>×</button>
        </span>
      ))}
      <button type="button" className="link small" onClick={onClearAll}>Clear all</button>
    </div>
  );
}
