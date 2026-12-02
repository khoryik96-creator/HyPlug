// The Job ads panel's one way to start an ad (1.104.0): a "New ad" button
// whose menu writes it from the job's own JD (the newest read), starts it
// blank from the job's details, or reads another file first. A file can also
// be dropped anywhere on the panel.
import { useEffect, useRef, useState } from "react";

import type { Schemas } from "../api/client";
import { EditIcon, FileIcon, PlusIcon, UploadIcon } from "./ActionIcons";
import { JD_TYPES } from "./JdDrop";

export function NewAdMenu({ kept, reading, onFromJd, onBlank, onFile }: {
  /** The JDs kept with the job, read (the newest first). */
  kept: Schemas["JdFile"][];
  /** A JD of the job still being read, if any. */
  reading?: Schemas["JdFile"];
  onFromJd: () => void; onBlank: () => void; onFile: (file: File) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Closes on a click elsewhere or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="new-ad" ref={root}>
      <button type="button" className="primary btn-icon" aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <PlusIcon /> New ad <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="new-ad-menu" role="menu" aria-label="New ad">
          {kept[0] && (
            <button type="button" role="menuitem" className="suggested" onClick={() => { setOpen(false); onFromJd(); }}>
              <FileIcon /><span><strong>From the job&apos;s JD</strong><span className="muted small">{kept[0].fileName}</span></span>
            </button>
          )}
          {!kept[0] && reading && (
            <button type="button" role="menuitem" disabled>
              <FileIcon /><span><strong>From the job&apos;s JD</strong><span className="muted small">Reading {reading.fileName}…</span></span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onBlank(); }}>
            <EditIcon /><span><strong>Blank ad</strong><span className="muted small">From the job&apos;s details</span></span>
          </button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); input.current?.click(); }}>
            <UploadIcon /><span><strong>From another file…</strong><span className="muted small">PDF, Word or text, or drop it on this panel</span></span>
          </button>
        </div>
      )}
      <input ref={input} type="file" hidden accept={JD_TYPES} aria-label="A JD to write an ad from" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }} />
    </div>
  );
}
