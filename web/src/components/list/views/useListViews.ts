// The views of a list and how many each finds: the ready-made ones and the
// person's own, opened by a press, saved from what the list shows.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../../api/client";
import { savedViewsKey } from "../../../api/keys";
import { isNarrowed, isReady, type ReadyView, readSaved, sameFind, type Shown } from "./views";

type Kind = Schemas["SavedViewKind"];
/** What a view is counted by. */
export type Counted<F> = Pick<Shown<F>, "filters" | "owners" | "folder">;

export interface ViewChip {
  key: string;
  label: string;
  /** How many it finds: undefined while not known, or not counted. */
  count: number | undefined;
  on: boolean;
  /** One of the person's own: opened, then changed (its changes can be saved in it). */
  changed: boolean;
  saved: boolean;
  /** Why it cannot be opened. */
  gone?: string;
  open: () => void;
}
export type ListViews = ReturnType<typeof useListViews>;

export function useListViews<F extends object>({ kind, listKey, ready, none, shown, show, count, listed, folderGone }: {
  kind: Kind;
  /** The list's query key: its records changed, so may the numbers have. */
  listKey: readonly unknown[];
  /** The ready-made ones; the first is everyone. */
  ready: ReadyView<F>[];
  /** No filter chosen. */
  none: F;
  shown: Shown<F>;
  show: (s: Shown<F>) => void;
  /** How many each finds, in their order (null: not counted). */
  count: (views: Counted<F>[]) => Promise<(number | null)[]>;
  /** The list has come: the numbers are asked for after it. */
  listed: boolean;
  folderGone: (id: string) => boolean;
}) {
  const client = useQueryClient();
  const key = [...savedViewsKey, kind];
  const saved = useQuery({ queryKey: key, staleTime: 60_000, queryFn: async () => unwrap(await api.GET("/v1/saved-views", { params: { query: { kind } } })).items });
  const own = (saved.data ?? []).map((v) => ({ id: v.id, name: v.name, holds: readSaved(v.query, none) }));
  // A search by words takes its time, and shows a page of the best: it is not counted.
  const asked: (Counted<F> & { key: string })[] = [
    ...ready.map((v) => ({ key: v.key, filters: v.filters, owners: [], folder: null })),
    ...own.filter((v) => !v.holds.q.trim()).map((v) => ({ key: v.id, filters: v.holds.filters, owners: v.holds.owners, folder: v.holds.folder })),
  ];
  const counts = useQuery({
    // The folders by themselves too: putting someone in one reads what is keyed by it again.
    queryKey: [...listKey, "counts", asked, ...asked.flatMap((v) => v.folder ?? [])], enabled: listed && !saved.isPending, staleTime: 60_000, placeholderData: keepPreviousData,
    queryFn: async () => {
      const found = await count(asked.map(({ filters, owners, folder }) => ({ filters, owners, folder })));
      return Object.fromEntries(asked.map((v, i) => [v.key, found[i] ?? undefined]));
    },
  });
  const [last, setLast] = useState<string | null>(null); // the saved view opened last
  const after = { onSettled: () => client.invalidateQueries({ queryKey: key }) };
  const save = useMutation({ ...after, mutationFn: async (name: string) => unwrap(await api.POST("/v1/saved-views", { body: { kind, name, query: { ...shown } } })) });
  const change = useMutation({ ...after, mutationFn: async ({ id, name }: { id: string; name?: string }) =>
    unwrap(await api.PATCH("/v1/saved-views/{savedViewId}", { params: { path: { savedViewId: id } }, body: name === undefined ? { query: { ...shown } } : { name } })) });
  const remove = useMutation({ ...after, mutationFn: async (id: string) => { unwrap(await api.DELETE("/v1/saved-views/{savedViewId}", { params: { path: { savedViewId: id } } })); } });

  if (last !== null && !isNarrowed(shown, none)) setLast(null); // all cleared: what is chosen next is no change of it
  // Which one is on: an own view that holds just what a ready-made one does only once it was opened itself.
  const same = own.filter((v) => sameFind(v.holds, shown)), likeReady = ready.find((v) => isReady(v, shown));
  const oneOfMine = same.find((v) => v.id === last) ?? (likeReady && !shown.q.trim() ? undefined : same[0]);
  const mine: ViewChip[] = own.map((v) => {
    const on = v === oneOfMine;
    return {
      key: v.id, label: v.name, count: counts.data?.[v.id], on, changed: last === v.id && !on && isNarrowed(shown, none), saved: true,
      gone: v.holds.folder !== null && folderGone(v.holds.folder) ? "Its folder was deleted, or is not shared with you any more" : undefined,
      open: () => { setLast(v.id); show(v.holds); },
    };
  });
  const usual: ViewChip[] = ready.map((v) => ({
    key: v.key, label: v.label, count: counts.data?.[v.key], on: !oneOfMine && v === likeReady, changed: false, saved: false,
    open: () => { setLast(null); show({ ...shown, filters: v.filters, owners: [], folder: null }); },
  }));
  const chips = [...usual, ...mine];
  const on = chips.find((v) => v.on);
  return {
    kind, chips, on,
    /** A ready-made view is on: its name says what the filters are. */
    said: on !== undefined && !on.saved,
    /** How many the whole list holds, where a view is what it shows. */
    total: on && !shown.q.trim() ? on.count : undefined,
    narrowed: isNarrowed(shown, none),
    save, change, remove, error: saved.error,
    /** Saves what the list shows; done once it is there. */
    keep: (name: string, done: () => void) => { save.mutate(name, { onSuccess: (v) => { setLast(v.id); done(); } }); },
  };
}
