// The lines of the industries' list, from what is typed or, with nothing
// typed, the person's favourites and every industry, closed until pressed.
import { type Named, type Names, WHOLE } from "./names";

export interface Pick {
  key: string;
  id: string;
  text: string;
  /** Beside it: its industry, where the name alone does not say. */
  grey?: string;
  on: boolean;
  /** An industry that opens (true: it is open), never chosen itself: its first line is "Whole industry". */
  fold?: boolean;
  /** In the open industry with this key. */
  under?: string;
}
export type Row = { head: string } | Pick;
export const isPick = (r: Row): r is Pick => "id" in r;

/** Whether what is typed has anything to look for. */
export const looksFor = (typed: string) => /[\p{L}\p{N}&]/u.test(typed);

/** favourites: in their order; unfolded: the industries open; chosen: marked. */
export function rowsOf(names: Names, { typed, favourites, unfolded, chosen }: {
  typed: string; favourites: readonly string[]; unfolded: readonly string[]; chosen: readonly string[];
}): Row[] {
  const on = (id: string) => chosen.includes(id);
  if (looksFor(typed)) return names.find(typed).map((n) => ({ key: n.id, id: n.id, text: n.short, grey: n.parentId ? n.industry : WHOLE, on: on(n.id) }));
  const starred = favourites.map(names.get).filter((n): n is Named => n?.active === true);
  const top: Row[] = starred.map((n) => ({ key: `f${n.id}`, id: n.id, text: n.short, grey: n.parentId ? n.apart : WHOLE, on: on(n.id) }));
  const all = names.roots.flatMap((root): Row[] => {
    const under = names.under(root.id), key = `g${root.id}`, fold = unfolded.includes(root.id);
    if (under.length === 0) return [{ key: root.id, id: root.id, text: root.short, on: on(root.id) }];
    const head: Row = { key, id: root.id, text: root.short, fold, on: chosen.some((id) => id === root.id || names.get(id)?.parentId === root.id) };
    if (!fold) return [head];
    return [head, { key: root.id, id: root.id, text: "Whole industry", on: on(root.id), under: key },
      ...under.map((n) => ({ key: n.id, id: n.id, text: n.short, grey: n.apart, on: on(n.id), under: key }))];
  });
  return top.length ? [{ head: "★ Your favourites" }, ...top, { head: "All industries" }, ...all] : all;
}
