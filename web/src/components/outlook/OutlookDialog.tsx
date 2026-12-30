// The Outlook editors' window: wide, and as wide as the person drags either
// side (kept in this browser); its content scrolls inside it. An attachment
// opened in it shows beside the message, the window then as wide as the screen. Docked, it sits
// on the right below the top bar, as wide as dragged from its left edge, and
// the mail beside it stays usable (the choice is kept in this browser). Opened
// from the docked mail it takes the dock's place, beside the page one is on.
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { DockRightIcon, IconButton } from "../ActionIcons";
import { ownCancel } from "../ownCancel";
import { Splitter, useStoredWidth } from "../Splitter";
import { WithPreviewBeside } from "./AttachmentPreview";

function watchWidth(change: () => void) {
  window.addEventListener("resize", change);
  return () => { window.removeEventListener("resize", change); };
}

const DOCK_KEY = "hiringplug.outlook.docked";

/**
 * Whether an editor opens docked on the right, and the button that changes it.
 * On the mail's full page: as last chosen there. From the docked mail (inDock):
 * always docked; the button puts that one message in the middle, the next one
 * opens docked again.
 */
export function useOutlookDock(inDock = false): { docked: boolean; button: ReactNode } {
  const [docked, setDocked] = useState(() => {
    if (inDock) return true;
    try { return localStorage.getItem(DOCK_KEY) === "1"; } catch { return false; }
  });
  const change = () => {
    setDocked(!docked);
    if (inDock) return;
    try { if (docked) localStorage.removeItem(DOCK_KEY); else localStorage.setItem(DOCK_KEY, "1"); } catch { /* private window: this visit only */ }
  };
  const tip = inDock ? (docked ? "Open it large, in the middle" : "Dock on the right, beside the page") : docked ? "Back to the middle" : "Dock on the right, to read mail beside it";
  return { docked, button: <IconButton label="Dock right" tip={tip} icon={<DockRightIcon />} pressed={docked} onClick={change} /> };
}

/**
 * Runs keep once what uses it has left the page: an editor in the docked mail
 * goes with the dock (the full mail opened, the calendar docked instead).
 */
export function useWhenGone(keep: () => void) {
  const latest = useRef(keep);
  useEffect(() => { latest.current = keep; });
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      queueMicrotask(() => { if (!here.current) latest.current(); }); // not when React only tries its effects out (StrictMode)
    };
  }, []);
}

/** The mail dock's own width (styles.css: .mail-docked .shell-content; .calendar-dock on a narrow screen). */
const dockWidth = (screen: number) => (screen <= 1050 ? Math.min(screen, 390) : Math.min(620, Math.max(380, Math.ceil(screen * 0.36))));

export function OutlookDialog({ className, labelledBy, onCancel, dialogRef, docked = false, inDock = false, children }: {
  className: string; labelledBy: string; onCancel: () => void; dialogRef?: RefObject<HTMLDialogElement | null>;
  /** On the right, not over the page: the mail beside it can still be read and opened. */
  docked?: boolean;
  /** Opened from the docked mail: docked, it covers the dock, never narrower than it; the page makes room when it is dragged wider. */
  inDock?: boolean;
  children: ReactNode;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const dialog = dialogRef ?? own;
  const screen = useSyncExternalStore(watchWidth, () => window.innerWidth);
  const max = Math.max(320, screen - 32);
  const min = Math.min(480, max);
  const [stored, setWidth] = useStoredWidth("hiringplug.outlook.editorWidth", 1200, 480, 2400);
  const [dockedStored, setDockedWidth] = useStoredWidth(inDock ? "hiringplug.outlook.inDockWidth" : "hiringplug.outlook.dockedWidth", inDock ? 320 : 640, inDock ? 320 : 420, 1600);
  const dockedMin = inDock ? dockWidth(screen) : 420, dockedMax = Math.max(inDock ? dockedMin : 320, screen - 360);
  // An attachment previewed beside the message: as wide as the screen allows while it shows.
  const [previewing, setPreviewing] = useState(false);
  const width = docked ? Math.min(inDock ? Math.max(dockedStored, dockedMin) : dockedStored, dockedMax) : previewing ? max : Math.min(stored, max);
  // Open before the content's own effects run, so the message editor can take the
  // focus (opening focuses the first control in the window). Docked, it is not
  // modal: what is beside it stays usable.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (node.open) node.close();
    if (docked) node.show(); else node.showModal();
  }, [dialog, docked]);
  // Docked below the top bar (whose height changes as the window narrows), and the page leaves room for it.
  // On a narrow screen the mail dock covers the top bar too, which is out of reach then: so does this.
  const top = useSyncExternalStore(watchWidth, () => (docked ? Math.max(0, Math.round(document.querySelector(".topbar:not([inert])")?.getBoundingClientRect().bottom ?? 0)) : 0));
  useLayoutEffect(() => {
    if (!docked) return;
    const root = document.documentElement;
    root.style.setProperty("--outlook-docked", `${String(width)}px`);
    return () => { root.style.removeProperty("--outlook-docked"); };
  }, [docked, width]);
  return (
    <dialog ref={dialog} className={`panel outlook-dialog ${className}${docked ? " docked" : ""}${docked && width < 540 ? " snug" : ""}`} aria-labelledby={labelledBy}
      style={docked ? { width: `${String(width)}px`, top: `${String(top)}px`, height: `calc(100dvh - ${String(top)}px)` } : { width: `${String(width)}px` }}
      onCancel={(event) => { if (ownCancel(event)) onCancel(); }}>
      <div className="outlook-dialog-body"><WithPreviewBeside enabled={!docked} onShowing={setPreviewing}>{children}</WithPreviewBeside></div>
      {/* After the content: never the control that opening the window focuses. */}
      {docked
        ? <Splitter label="Editor width" className="outlook-dialog-edge start" edge="start" value={width} min={dockedMin} max={Math.max(dockedMin, dockedMax)} onChange={setDockedWidth} />
        : <>
          <Splitter label="Editor width, left edge" className="outlook-dialog-edge start" edge="start" scale={2} value={width} min={min} max={max} onChange={setWidth} />
          <Splitter label="Editor width, right edge" className="outlook-dialog-edge end" scale={2} value={width} min={min} max={max} onChange={setWidth} />
        </>}
    </dialog>
  );
}
