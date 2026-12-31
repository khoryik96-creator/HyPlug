// A button that opens a short menu of choices, each with an optional muted
// line under it (1.209.0: taken out of the Job ads panel's New ad menu, so the
// panel's Download, Links and status menus work the same way). It closes on a
// click elsewhere, on Escape or on a choice (back to its button); arrow keys, Home and End
// move between the choices, Tab leaves. The list stays inside the window.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

const ITEMS = "[role=menuitem]:not(:disabled):not([aria-disabled=true])";

export function ActionMenu({ label, name, buttonClass, title, menuClass = "", caret = true, children }: {
  /** What the button shows (its ▾ is added, unless caret is false). */
  label: ReactNode;
  caret?: boolean;
  /** The menu's name for screen readers. */
  name: string;
  buttonClass?: string;
  /** A tip on the button. */
  title?: string;
  menuClass?: string;
  /** The choices (menuitem buttons or links); close() shuts the menu. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  // Opened, the list is moved sideways if it would run past the window (a phone), and its first choice has the focus.
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    const r = el.getBoundingClientRect();
    const edge = document.documentElement.clientWidth - 16;
    const shift = r.left < 16 ? 16 - r.left : r.right > edge ? edge - r.right : 0;
    if (shift) el.style.transform = `translateX(${String(shift)}px)`;
    el.querySelector<HTMLElement>(ITEMS)?.focus();
  }, [open]);
  return (
    <div className="action-menu" ref={root}>
      <button ref={trigger} type="button" className={buttonClass} title={title} aria-haspopup="menu" aria-expanded={open}
        onClick={() => { setOpen(!open); }}>
        {label}{caret && <> <span className="caret" aria-hidden="true">▾</span></>}
      </button>
      {open && (
        <div ref={list} className={`action-menu-list ${menuClass}`.trim()} role="menu" aria-label={name}
          onKeyDown={(e) => {
            const items = [...e.currentTarget.querySelectorAll<HTMLElement>(ITEMS)];
            const at = items.indexOf(document.activeElement as HTMLElement);
            const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
            const to = moves[e.key];
            if (to !== undefined) { e.preventDefault(); items[(to + items.length) % items.length]?.focus(); }
            else if (e.key === "Tab") setOpen(false);
          }}
          // A choice taken (a click, Enter or Space), the focus goes back to the button (1.209.1: it was left on nothing, so Tab started again at the top of the page).
          onClick={(e) => { if ((e.target as Element).closest("[role=menuitem]")) trigger.current?.focus(); }}>
          {children(() => { setOpen(false); })}
        </div>
      )}
    </div>
  );
}

/** A choice in an ActionMenu: its words, a muted line under them and an icon before them if given. */
export function MenuChoice({ children, note, icon, onClick, disabled, className }: {
  children: ReactNode; note?: ReactNode; icon?: ReactNode; onClick: () => void; disabled?: boolean; className?: string;
}) {
  return (
    <button type="button" role="menuitem" className={className} disabled={disabled} onClick={onClick}>
      {icon}<span><strong>{children}</strong>{note && <span className="muted small">{note}</span>}</span>
    </button>
  );
}
