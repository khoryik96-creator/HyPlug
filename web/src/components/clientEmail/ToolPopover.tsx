// A toolbar button that opens a small panel under it: the line spacing menu,
// the table picker, a table's colours (1.262.0). The caret stays where it is
// in the message. Escape closes the panel alone, not the window the email is
// in; so do a click elsewhere, a choice, and Tab out of a menu. In a menu the
// arrow keys, Home and End move between the choices.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

const CHOICES = "[role^=menuitem]";

export function ToolPopover({ label, icon, className, kind, disabled = false, children }: {
  /** The button's and the panel's name. */
  label: string;
  icon: ReactNode;
  className: string;
  kind: "menu" | "dialog";
  /** Nothing can be changed now: the panel does not open, and closes. */
  disabled?: boolean;
  /** The panel, made afresh each time it opens. */
  children: (close: () => void) => ReactNode;
}) {
  const [asked, setOpen] = useState(false);
  const open = asked && !disabled;
  const root = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = button.current;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape, true); // before the window around the email hears it
    return () => {
      document.removeEventListener("mousedown", away); document.removeEventListener("keydown", escape, true);
      // A choice made with no caret in the message to go back to: the focus is not lost with the panel.
      if (document.activeElement === document.body) opener?.focus({ preventScroll: true });
    };
  }, [open]);
  // Moved sideways if it would run past the screen or the window the email is in (a phone), its present choice (or its first) with the focus.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const { left, right } = el.getBoundingClientRect();
    const edge = Math.min(document.documentElement.clientWidth, el.closest("dialog")?.getBoundingClientRect().right ?? Infinity) - 12;
    const shift = right > edge ? Math.max(edge - right, 12 - left) : 0;
    if (shift) el.style.transform = `translateX(${String(shift)}px)`;
    (el.querySelector<HTMLElement>("[aria-checked=true], [data-first]") ?? el.querySelector<HTMLElement>(CHOICES))?.focus({ preventScroll: true });
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" }); // jsdom has none
  }, [open]);
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") { setOpen(false); return; }
    const choices = [...e.currentTarget.querySelectorAll<HTMLElement>(CHOICES)];
    const at = choices.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: choices.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choices[(to + choices.length) % choices.length]?.focus();
  };
  return (
    <span className="tool-popover" ref={root}>
      <button ref={button} type="button" className={className} aria-label={label} data-tip={open ? undefined : label} aria-haspopup={kind} aria-expanded={open} disabled={disabled}
        onMouseDown={(e) => { e.preventDefault(); }} onClick={() => { setOpen(!open); }}>{icon}</button>
      {open && <div ref={panel} className="tool-panel" role={kind} aria-label={label} onKeyDown={kind === "menu" ? move : undefined}
        onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}>{children(() => { setOpen(false); })}</div>}
    </span>
  );
}
