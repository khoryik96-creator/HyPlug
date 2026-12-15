// Under a candidate search (1.196.0): people kept in the JobAdder archive
// whose name, email or phone matches, each badged with when they were last
// active there, opening on their archive page (Bring into HyPlug is there).
// Shown only when some match; nothing is said for none. Someone shown by
// their CV's name carries JobAdder's too, and someone brought in under their
// CV's name, found by JobAdder's, opens as the candidate (1.206.0).
import { useQuery } from "@tanstack/react-query";

import { jobadderKey } from "../../api/keys";
import { archiveBadge, findArchive, foundHref, jobadderAlias } from "./jobadder";
import "./archive.css";

const SHOWN = 10;

export function FromJobAdder({ q }: { q: string }) {
  const text = q.trim();
  const found = useQuery({ queryKey: [...jobadderKey, "list", text], queryFn: () => findArchive(text, SHOWN), enabled: text !== "" });
  const people = found.data?.items ?? [];
  if (people.length === 0) return null;
  return (
    <section className="panel from-jobadder" aria-label="From JobAdder">
      <h3>From JobAdder <span className="muted small">{people.every((p) => !p.candidateId)
        ? "not in HyPlug yet: open one to see their record and bring them in"
        : "open one to see their record, or the candidate they are in HyPlug"}</span></h3>
      <ul>
        {people.map((p) => (
          <li key={p.id}>
            <a href={foundHref(p)}>{p.fullName}</a> <span className="badge jobadder">{p.candidateId ? "In HyPlug" : archiveBadge(p.lastActiveAt)}</span>
            <span className="muted small">{[jobadderAlias(p), [p.currentTitle, p.currentEmployer].filter(Boolean).join(" · "), p.email ?? p.phone].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
      {found.data?.more && <p className="muted small">More match: add a word to narrow it.</p>}
    </section>
  );
}
