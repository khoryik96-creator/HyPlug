// Who is open beside the list: chosen by pressing a name, or one after the
// other with Previous and Next (also into the next page of results, once it is
// in). A new search starts again at its first person, but for someone with
// something typed and not saved: they stay open, in the list or not, until
// another is opened or looked for.
import { useState } from "react";

export function useOpenOne<T>({ items, idOf, searchKey, held, onMore, loadingMore }: {
  items: readonly T[];
  idOf: (item: T) => string;
  /** What was searched for: another search, another first person. */
  searchKey: string;
  /** Whoever stays open whatever is searched for. */
  held: T | null;
  /** Loads the next page of results (when there is one): Next goes on into it. */
  onMore?: () => void;
  loadingMore: boolean;
}) {
  const [picked, setPicked] = useState<{ key: string; id: string; at: number; stays?: T } | null>(null);
  const [wish, setWish] = useState<{ key: string; id: string } | null>(null); // Next was pressed on this last person
  const mine = picked?.key === searchKey ? picked : null;
  // Once the next page is in, Next carries on into it.
  const nextWhenLoaded = wish?.key === searchKey ? wish.id : null;
  const after = nextWhenLoaded ? items.findIndex((x) => idOf(x) === nextWhenLoaded) + 1 : 0;
  const waiting = after > 0 ? items[after] : undefined;
  const waitingFor = waiting && idOf(waiting);
  const stays = held ?? mine?.stays;
  const wanted = (held ? idOf(held) : undefined) ?? waitingFor ?? mine?.id;
  const found = items.findIndex((x) => idOf(x) === wanted);
  // Taken off the list (out of the folder, another status): the one now in their place. Someone who stays and is not in it: before its first.
  const at = found >= 0 ? found : stays ? -1 : Math.max(0, Math.min(mine?.at ?? 0, items.length - 1));
  const current = items[at] ?? stays;
  const last = at >= items.length - 1;
  const open = (i: number) => {
    const item = items[i];
    if (!item) return false;
    setPicked({ key: searchKey, id: idOf(item), at: i });
    setWish(null);
    return true;
  };
  return {
    at, current, open,
    /** No longer held (what was typed is saved): still the one open in this search. */
    keep: (item: T) => { setPicked({ key: searchKey, id: idOf(item), at: Math.max(0, at), stays: item }); setWish(null); },
    following: items[at + 1],
    /** On the last person shown, with more to load: Next loads them. */
    loads: last && onMore !== undefined,
    ends: last && !onMore,
    /** Next's page is on its way; not once loading it failed: it can be pressed again. */
    loading: nextWhenLoaded !== null && !waitingFor && loadingMore,
    /** The next person (true), or the next page asked for. */
    next: () => {
      if (!last) return open(at + 1);
      if (onMore && current) { setWish({ key: searchKey, id: idOf(current) }); onMore(); } // again if a load failed
      return false;
    },
    previous: () => open(at - 1),
  };
}
