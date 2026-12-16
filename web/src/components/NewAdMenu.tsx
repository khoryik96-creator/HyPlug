// The Job ads panel's one way to start an ad (1.104.0): a "New ad" button
// whose menu writes it from the job's own JD (the newest read), starts it
// blank from the job's details, or reads another file first. A file can also
// be dropped anywhere on the panel.
import { useRef } from "react";

import type { Schemas } from "../api/client";
import { ActionMenu } from "./ActionMenu";
import { EditIcon, FileIcon, PlusIcon, UploadIcon } from "./ActionIcons";
import { JD_TYPES } from "./JdDrop";

export function NewAdMenu({ kept, reading, onFromJd, onBlank, onFile }: {
  /** The JDs kept with the job, read (the newest first). */
  kept: Schemas["JdFile"][];
  /** A JD of the job still being read, if any. */
  reading?: Schemas["JdFile"];
  onFromJd: () => void; onBlank: () => void; onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // The menu (keys, Escape, a click elsewhere) is the shared ActionMenu (1.209.0).
  return (
    <div className="new-ad">
      <ActionMenu label={<><PlusIcon /> New ad</>} name="New ad" buttonClass="primary btn-icon" menuClass="new-ad-menu">
        {(close) => <>
          {kept[0] && (
            <button type="button" role="menuitem" className="suggested" onClick={() => { close(); onFromJd(); }}>
              <FileIcon /><span><strong>From the job&apos;s JD</strong><span className="muted small">{kept[0].fileName}</span></span>
            </button>
          )}
          {!kept[0] && reading && (
            <button type="button" role="menuitem" disabled>
              <FileIcon /><span><strong>From the job&apos;s JD</strong><span className="muted small">Reading {reading.fileName}…</span></span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { close(); onBlank(); }}>
            <EditIcon /><span><strong>Blank ad</strong><span className="muted small">From the job&apos;s details</span></span>
          </button>
          <button type="button" role="menuitem" onClick={() => { close(); input.current?.click(); }}>
            <UploadIcon /><span><strong>From another file…</strong><span className="muted small">PDF, Word, text or a picture, or drop it on this panel</span></span>
          </button>
        </>}
      </ActionMenu>
      <input ref={input} type="file" hidden accept={JD_TYPES} aria-label="A JD to write an ad from" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }} />
    </div>
  );
}
