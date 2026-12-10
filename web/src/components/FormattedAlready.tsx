// CV and files › Format a CV, with a formatted CV saved already: asked first
// (1.161.0), to open the one saved, make another, or not.
import type { Document } from "../api/client";

const made = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Format a CV, with a formatted CV saved already: open it, make another, or not (1.161.0). */
export function FormattedAlready({ formatted, onOpen, onFormat, onCancel }: {
  formatted: Document[]; onOpen: (id: string) => void; onFormat: () => void; onCancel: () => void;
}) {
  const newest = [...formatted].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest) return null;
  return (
    <div className="warning format-already" role="alertdialog" aria-label="A formatted CV is saved already">
      <p><strong>{formatted.length === 1 ? "This profile has a formatted CV already" : `This profile has ${String(formatted.length)} formatted CVs already`}</strong>:
        {" "}{newest.fileName}, made {made(newest.createdAt)}. Format another one?</p>
      <div className="row">
        <button type="button" className="doc-btn" onClick={() => { onOpen(newest.id); }}>Open it</button>
        <button type="button" className="doc-btn primary" autoFocus onClick={onFormat}>Format another</button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
