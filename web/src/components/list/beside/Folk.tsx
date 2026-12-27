import type { ReactNode } from "react";

/** People in short rows: their initials in their colour, who they are, and what can be done. */
export function Folk({ people }: { people: { id: string; href: string; name: string; under: string; letters: string; fill: string; edge: string; is?: string; acts?: ReactNode }[] }) {
  return (
    <ul className="cvs-folk">
      {people.map((p) => (
        <li key={p.id}>
          <span className="cvs-face" style={{ background: p.fill, boxShadow: `inset 0 0 0 2px ${p.edge}` }} title={p.is} aria-hidden="true">{p.letters}</span>
          <span className="who"><a href={p.href}>{p.name}</a><small title={p.under}>{p.under}</small></span>
          {p.acts && <span className="row-acts">{p.acts}</span>}
        </li>
      ))}
    </ul>
  );
}
