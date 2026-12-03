// The Outlook and Calendar icons in the top bar (1.111.0): a click opens the
// full page at once; pointing at one (or moving to it with the keyboard)
// shows Dock under it, which docks it on the right of the page shown (Close
// dock while it is docked). Separate dock icons beside them confused people.
// Moving away, choosing, or Escape closes it.
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";

import { CloseIcon, DockRightIcon } from "./ActionIcons";

/** How long the pointer may be away (crossing the gap to Dock) before it closes (ms). */
const LEAVE_MS = 250;

export function TopbarDockMenu({ name, href, icon, iconRef, current, docked, onOpen, onDock, onUndock }: {
  /** The icon's name: "Outlook" or "Calendar". */
  name: string;
  href: string;
  icon: ReactNode;
  iconRef: Ref<HTMLAnchorElement>;
  /** Its full page is the one shown. */
  current: boolean;
  docked: boolean;
  /** The icon clicked: the full page opens. */
  onOpen: () => void;
  onDock: () => void;
  onUndock: () => void;
}) {
  const [open, setOpen] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(leaving.current); }, []);
  const show = () => { clearTimeout(leaving.current); setOpen(true); };
  const hide = () => { clearTimeout(leaving.current); setOpen(false); };
  const choose = (act: () => void) => () => { hide(); act(); };
  return (
    <div className="topbar-dock-menu" onMouseEnter={show} onMouseLeave={() => { clearTimeout(leaving.current); leaving.current = setTimeout(() => { setOpen(false); }, LEAVE_MS); }}
      onFocus={show} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) hide(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); hide(); } }}>
      <a ref={iconRef} className="settings-link topbar-shortcut" href={href} aria-label={name}
        aria-current={current ? "page" : undefined} onClick={choose(onOpen)}>{icon}</a>
      {open && <div className="topbar-dock-list" role="group" aria-label={`${name} options`}>
        {docked
          ? <button type="button" onClick={choose(onUndock)}><CloseIcon /><span>Close dock</span></button>
          : <button type="button" onClick={choose(onDock)}><DockRightIcon /><span>Dock</span></button>}
      </div>}
    </div>
  );
}
