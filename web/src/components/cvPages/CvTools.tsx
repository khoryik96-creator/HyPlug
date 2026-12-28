// The small buttons over a CV's pages, and how large the pages are shown:
// smaller, as wide as there is room, bigger.
import type { ReactNode } from "react";

import "./cv-pages.css";

const STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];
/** The next step up or down from a zoom, which may be between two (as wide as there is room); none past the last. */
export const nextZoom = (from: number, up: boolean): number | undefined =>
  up ? STEPS.find((z) => z > from + 0.005) : STEPS.findLast((z) => z < from - 0.005);

/** How large the pages get at most where there is all the room. */
export const widestZoom = () => (window.innerWidth > 1700 ? 1.3 : 1.15);

const percent = (zoom: number) => `${String(Math.round(zoom * 100))}%`;

export function ZoomTools({ zoom, onZoom }: {
  /** The zoom the pages are shown at. */
  zoom: number;
  /** null: as wide as there is room. */
  onZoom: (zoom: number | null) => void;
}) {
  const step = (up: boolean) => {
    const next = nextZoom(zoom, up);
    return { disabled: next === undefined, onClick: () => { if (next !== undefined) onZoom(next); } };
  };
  return (
    <span className="cvs-zooms">
      <CvTool label="Smaller" icon={<Line d="M3.5 8h9" />} {...step(false)} />
      <button type="button" className="cvs-zoom" title="As wide as there is room" aria-label={`Shown at ${percent(zoom)}. Press for as wide as there is room`} onClick={() => { onZoom(null); }}>{percent(zoom)}</button>
      <CvTool label="Bigger" icon={<Line d="M3.5 8h9M8 3.5v9" />} {...step(true)} />
    </span>
  );
}

export function CvTool({ label: says, icon, onClick, disabled }: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className="cvs-tool" aria-label={says} title={says} disabled={disabled} onClick={onClick}>{icon}</button>;
}

export const Line = ({ d }: { d: string }) => <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
