// The Today list, its Archive, and what the buttons do: Done, Later, Stop and
// Not a fit are marks (POST /v1/today/marks; Undo and Put back take one
// back). A lead's Done is its follow-up sent; its Later (two days on) and
// Stop are the lead's own. A row leaves the list at once, and a done one is
// under "Done today" at once; both are read again after.
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { jobLeadsKey } from "../LeadRow";
import { localDay } from "../noteDates";
import { archiveKey, type Filter, type Gone, leadsOwn, type TodayItem, type TodayList, todayKey, without } from "./todayModel";

export type LaterWhen = NonNullable<Schemas["TodayMarkCreate"]["later"]>;
/** byKey: pressed from the keyboard, so the focus goes on to the next row's Done. */
export type Choice = { it: TodayItem; gone: Gone; later?: LaterWhen; byKey?: boolean };

/** The list (enabled: whether to read it; staleTime: how old it may be before coming back to the window reads it again). */
export function useTodayList(filter: Filter) {
  return useQuery({
    queryKey: [...todayKey, filter],
    queryFn: async () => unwrap(await api.GET("/v1/today", { params: { query: filter === "all" ? {} : { category: filter } } })),
    placeholderData: keepPreviousData, // the last rows stay while another filter loads
    refetchInterval: 5 * 60_000,
  });
}

/** The Archive: what the person finished in the last 30 days, a page at a time, newest first. */
export function useTodayArchive() {
  return useInfiniteQuery({
    queryKey: archiveKey,
    queryFn: async ({ pageParam }) => unwrap(await api.GET("/v1/today/archive", { params: { query: pageParam ? { cursor: pageParam } : {} } })),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

type Kind = TodayItem["kind"];

/**
 * The Today rows of some kinds only (Bola's nudges), cut to 30 after they are picked. Under todayKey, so
 * the list's choices (Done, Later) update and read it again as they do the dashboard's.
 */
export function useTodayKinds(kinds: readonly Kind[], { enabled = true, staleTime = 0 }: { enabled?: boolean; staleTime?: number } = {}) {
  return useQuery({
    queryKey: [...todayKey, "kinds", ...kinds], enabled, staleTime,
    queryFn: async () => unwrap(await api.GET("/v1/today", { params: { query: { kind: [...kinds] } } })),
    refetchInterval: 5 * 60_000,
  });
}

/** What pressing a choice sends (zone: the agency's, whose day a lead's "In 2 days" counts from, as on Leads › Today). */
async function send({ it, gone, later }: Choice, zone?: string) {
  const lead = it.refs.leadId;
  if (lead && gone !== "done" && leadsOwn(it)) { // the lead's own Later and Stop
    const followUpOn = gone === "later" ? localDay(2, new Date(), zone) : null;
    return unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: lead } }, body: { version: it.refs.leadVersion ?? 0, followUpOn } }));
  }
  const version = gone === "not_a_fit" ? it.refs.applicationVersion : gone === "done" ? it.refs.leadVersion : undefined;
  return unwrap(await api.POST("/v1/today/marks", { body: {
    key: it.key, mark: gone,
    ...(gone === "later" ? { later: later ?? "tomorrow" } : {}),
    ...(gone === "done" ? { fact: it.fact } : {}), // as they saw it: what happened since brings it back
    ...(version ? { version } : {}),
  } }));
}

/** What a row undone or put back is: the row itself, or its line in the Archive. */
export type Back = Pick<TodayItem, "key" | "kind"> & { refs?: TodayItem["refs"] };

/**
 * How long after a press no row's buttons work: the row leaves at once and
 * the next one comes up under the pointer with its button in the same place,
 * where the second click of a double click would press it. A double click is
 * two presses within half a second, and the second takes a moment.
 */
export const SETTLE_MS = 600;

/** The choices, and busy: while one is sent and until the rows have settled after it, when none can be pressed. */
export function useTodayChoices(zone?: string) {
  const queryClient = useQueryClient();
  const [settling, setSettling] = useState(false);
  useEffect(() => {
    if (!settling) return;
    const t = setTimeout(() => { setSettling(false); }, SETTLE_MS);
    return () => { clearTimeout(t); };
  }, [settling]);
  const refresh = async (it: Back) => {
    await Promise.all([archiveKey, todayKey].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    if (it.kind === "task") void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    if (it.kind === "lead_follow_up") void queryClient.invalidateQueries({ queryKey: jobLeadsKey });
    if (it.refs?.applicationId) void queryClient.invalidateQueries({ queryKey: ["applications"] });
  };
  const choose = useMutation({
    mutationFn: (c: Choice) => send(c, zone),
    onMutate: async ({ it, gone, later }) => {
      setSettling(true);
      await queryClient.cancelQueries({ queryKey: todayKey });
      queryClient.setQueriesData<TodayList>({ queryKey: todayKey }, (list) => list && without(list, it, gone, later !== "later_today"));
    },
    onSettled: (_data, _error, { it }) => refresh(it),
  });
  const undo = useMutation({
    onMutate: () => { setSettling(true); },
    mutationFn: async (it: Back) => { unwrap(await api.DELETE("/v1/today/marks", { params: { query: { key: it.key } } })); },
    onSettled: (_data, _error, it) => refresh(it),
  });
  return { choose, undo, busy: choose.isPending || undo.isPending || settling };
}
