// A small button that opens a short list of choices under it ("Later ▾":
// later today, tomorrow, next week). Escape or a click elsewhere closes it.
import { type ReactNode, useEffect, useRef, useState } from "react";

export function TodayMenu({ label, aria, className = "td-sm", disabled, items }: {
  label: ReactNode; aria: string; className?: string; disabled?: boolean;
  items: { label: string; onPick: () => void }[];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <span className="td-menu" ref={box}>
      <button type="button" className={className} aria-label={aria} aria-haspopup="menu" aria-expanded={open} disabled={disabled}
        onClick={() => { setOpen(!open); }}>{label}</button>
      {open && (
        <span className="menu-list" role="menu" aria-label={aria}>
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" onClick={() => { setOpen(false); i.onPick(); }}>{i.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}
