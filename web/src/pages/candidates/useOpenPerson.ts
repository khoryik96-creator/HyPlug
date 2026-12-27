// Who is open beside the list: chosen by pressing a name, or one after the
// other with Previous and Next (also into the next page of results, once it is
// in). A new search starts again at its first person.
import { useState } from "react";

import type { Hit } from "./useCandidateSearch";

export function useOpenPerson({ hits, searchKey, onMore }: {
  hits: readonly Hit[];
  /** What was searched for: another search, another first person. */
  searchKey: string;
  /** Loads the next page of results (when there is one): Next goes on into it. */
  onMore?: () => void;
}) {
  const [picked, setPicked] = useState<{ key: string; id: string; at: number } | null>(null);
  const [nextWhenLoaded, setNextWhenLoaded] = useState<string | null>(null); // Next was pressed on this last person
  const mine = picked?.key === searchKey ? picked : null;
  // Once the next page is in, Next carries on into it.
  const after = nextWhenLoaded ? hits.findIndex((h) => h.candidate.id === nextWhenLoaded) + 1 : 0;
  const waitingFor = after > 0 ? hits[after]?.candidate.id : undefined;
  const wanted = waitingFor ?? mine?.id;
  const found = hits.findIndex((h) => h.candidate.id === wanted);
  // Taken off the list (out of the folder, another status): the one now in their place.
  const at = found >= 0 ? found : Math.max(0, Math.min(mine?.at ?? 0, hits.length - 1));
  const current = hits[at];
  const last = at === hits.length - 1;
  const open = (i: number) => {
    const h = hits[i];
    if (!h) return false;
    setPicked({ key: searchKey, id: h.candidate.id, at: i });
    setNextWhenLoaded(null);
    return true;
  };
  return {
    at, current, open,
    following: hits[at + 1]?.candidate,
    /** On the last person shown, with more to load: Next loads them. */
    loads: last && onMore !== undefined,
    ends: last && !onMore,
    loading: nextWhenLoaded !== null && !waitingFor,
    /** The next person (true), or the next page asked for. */
    next: () => {
      if (!last) return open(at + 1);
      if (onMore && current) { setNextWhenLoaded(current.candidate.id); onMore(); } // again if a load failed
      return false;
    },
    previous: () => open(at - 1),
  };
}
