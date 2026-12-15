// JobAdder's own duplicates (1.205.0), on an archive person's page: the
// other records JobAdder kept of the same person (the same email or LinkedIn
// profile, or the same phone and a name that agrees). Bringing this one in
// brings them in too, as the one candidate, with their notes and files.
import type { Schemas } from "../../api/client";
import { archiveHref, MATCHED_BY } from "./jobadder";

export function AlsoInJobAdder({ alike }: { alike: Schemas["JobadderAlike"][] }) {
  if (alike.length === 0) return null;
  return (
    <section className="panel archive-alike" aria-label="Also in JobAdder">
      <h3>Also in JobAdder as</h3>
      <ul>
        {alike.map((a) => (
          <li key={a.id}>
            <a href={archiveHref(a.id)}>{a.fullName}</a>
            <span className="muted small">candidate {a.jobadderId} · {MATCHED_BY[a.by] ?? "same details"}</span>
            {a.candidateId && <a className="small" href={`#/candidates/${a.candidateId}`}>in HyPlug</a>}
          </li>
        ))}
      </ul>
      <p className="muted small">The same person, kept more than once in JobAdder. Bringing one in brings them all in as one candidate, with the notes and files of each.</p>
    </section>
  );
}
