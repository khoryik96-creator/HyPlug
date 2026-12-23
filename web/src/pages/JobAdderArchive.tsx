// The JobAdder archive list (1.205.0): everyone kept from JobAdder and not
// brought into HyPlug yet, most recently active first, found by name, email
// or phone. Each says whether they are in HyPlug already (the same email or
// LinkedIn profile, or the same phone and a name that agrees, linking to
// that candidate) or a possible match, and whether JobAdder kept them more
// than once. Many can be brought in at once (see BringMany). Someone their
// CV renamed shows the CV's name with JobAdder's beside it, and a search by
// JobAdder's name also finds them once brought in, opening the candidate
// (the CV check, 1.206.0).
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { jobadderKey } from "../api/keys";
import { ErrorMessage } from "../components/ErrorMessage";
import { BringAll } from "../components/jobadder/BringAll";
import { BringMany } from "../components/jobadder/BringMany";
import { AlsoBadge, InHyPlugBadge } from "../components/jobadder/InHyPlug";
import { NoPaidAi } from "../components/jobadder/NoPaidAi";
import { type ArchiveShow, archiveBadge, foundHref, jobadderAlias, listArchive } from "../components/jobadder/jobadder";
import { useDebounced } from "../components/useDebounced";
import { hashParam } from "../hashQuery";
import "../components/jobadder/archive.css";

const PAGE = 50;
const SHOWS: [ArchiveShow, string][] = [["all", "All"], ["new", "Not in HyPlug yet"], ["in_hyplug", "Already in HyPlug"], ["possible", "Possible match"]];

/** canBringAll: owners and admins, who may also bring in everyone at once (BringAll, 1.261.0). */
export function JobAdderArchive({ canBring, canBringAll = false }: { canBring: boolean; canBringAll?: boolean }) {
  const [typed, setTyped] = useState(() => hashParam("q"));
  const [show, setShow] = useState<ArchiveShow>("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const q = useDebounced(typed.trim(), 250);
  const list = useInfiniteQuery({
    queryKey: [...jobadderKey, "archive", q, show],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listArchive(q, show, pageParam, PAGE),
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const people = list.data?.pages.flatMap((p) => p.items) ?? [];
  const tick = (id: string, on: boolean) => {
    setTicked((was) => { const now = new Set(was); if (on) now.add(id); else now.delete(id); return now; });
  };
  return (
    <main className="roomy">
      <a href="#/candidates">← Candidates</a>
      <h1>JobAdder archive</h1>
      <p className="muted">Everyone kept from JobAdder and not brought into HyPlug yet, most recently active first. Open one to see their record.</p>
      {canBring && <NoPaidAi />}
      {canBringAll && <BringAll canStart={canBring} />}
      <div className="row archive-filters">
        <input type="search" aria-label="Search the archive" placeholder="Name, email or phone" value={typed}
          onChange={(e) => { setTyped(e.target.value); setTicked(new Set()); }} />
        <div className="segmented" role="group" aria-label="Show">
          {SHOWS.map(([v, name]) => (
            <button key={v} type="button" className={show === v ? "on" : undefined} aria-pressed={show === v} onClick={() => { setShow(v); setTicked(new Set()); }}>{name}</button>
          ))}
        </div>
      </div>
      {canBring && <BringMany selected={[...ticked]} q={q} show={show} onStarted={() => { setTicked(new Set()); }} />}
      {list.error && <ErrorMessage error={list.error} />}
      {list.isPending ? <p className="muted">Loading…</p> : people.length === 0 ? <p className="muted">{list.hasNextPage ? "None yet among those read: show more to read on." : `No one here${q ? " matches" : ""}.`}</p> : (
        <ul className="panel archive-list" aria-label="Archive people">
          {people.map((p) => (
            <li key={p.id}>
              {canBring && !p.candidateId && <input type="checkbox" aria-label={`Select ${p.fullName}`} checked={ticked.has(p.id)} onChange={(e) => { tick(p.id, e.target.checked); }} />}
              <div>
                <a href={foundHref(p)}>{p.fullName}</a> <span className="badge jobadder">{p.candidateId ? "In HyPlug" : archiveBadge(p.lastActiveAt)}</span>
                {!p.candidateId && <><InHyPlugBadge match={p.inHyplug} /> <AlsoBadge n={p.alsoInJobadder} /></>}
                <div className="muted small">{[jobadderAlias(p), [p.currentTitle, p.currentEmployer].filter(Boolean).join(" · "), p.email, p.phone].filter(Boolean).join(" · ")}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <button type="button" disabled={list.isFetchingNextPage} onClick={() => { void list.fetchNextPage(); }}>
          {list.isFetchingNextPage ? "Loading…" : "Show more"}
        </button>
      )}
    </main>
  );
}
