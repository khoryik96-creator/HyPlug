// Over what is open beside a list: whose it is, in the pale colour of their
// status, role or category as in the list, and what is done most with them.
import type { ReactNode } from "react";

export function Band({ fill, edge, letters, square = false, name, says, under, chips, acts, children }: {
  /** The colour behind it, and the one round the initials. */
  fill: string; edge: string;
  letters: string;
  /** A company's initials stand in a square. */
  square?: boolean;
  name: string;
  /** Beside the name (a candidate's status). */
  says?: ReactNode;
  under: ReactNode;
  /** Under those: what they are, in a word each. */
  chips?: ReactNode;
  acts: ReactNode;
  /** The last line, over the whole width. */
  children?: ReactNode;
}) {
  return (
    <header className="cvs-band" style={{ background: fill }}>
      <span className={`cvs-disc${square ? " square" : ""}`} style={{ boxShadow: `inset 0 0 0 3px ${edge}` }} aria-hidden="true">{letters}</span>
      <div className="cvs-person">
        <div className="cvs-person-top"><h3>{name}</h3>{says}</div>
        <div className="cvs-person-job">{under}</div>
        {chips && <div className="cvs-chips">{chips}</div>}
      </div>
      <div className="cvs-acts">{acts}</div>
      {children}
    </header>
  );
}

/** A word on them: a chip, with a dot in its colour. */
export function BandChip({ color, dot, children, title }: { color?: string; dot?: string; children: ReactNode; title?: string }) {
  return <span className="cvs-status" style={{ color }} title={title}>{dot && <i style={{ background: dot }} aria-hidden="true" />}{children}</span>;
}
