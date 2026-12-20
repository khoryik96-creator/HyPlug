// The Today list and what its buttons do: Done, Later and Stop are marks
// (POST /v1/today/marks; Undo takes one back), Not a fit closes the
// application, and a lead's follow-up keeps its own Sent, Later (two days
// on) and Stop. A row leaves the list at once; the list is read again after.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { jobLeadsKey } from "../LeadRow";
import { localDay } from "../noteDates";
import { type Filter, type Gone, type TodayItem, type TodayList, todayKey, without } from "./todayModel";

export type LaterWhen = NonNullable<Schemas["TodayMarkCreate"]["later"]>;
export type Choice = { it: TodayItem; gone: Gone; later?: LaterWhen };

/** The list (enabled: whether to read it; staleTime: how old it may be before coming back to the window reads it again). */
export function useTodayList(filter: Filter) {
  return useQuery({
    queryKey: [...todayKey, filter],
    queryFn: async () => unwrap(await api.GET("/v1/today", { params: { query: filter === "all" ? {} : { category: filter } } })),
    placeholderData: keepPreviousData, // the last rows stay while another filter loads
    refetchInterval: 5 * 60_000,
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
  if (it.kind === "lead_follow_up" && lead) { // the lead's own Sent, Later and Stop
    const version = it.refs.leadVersion ?? 0;
    if (gone === "done") return unwrap(await api.POST("/v1/job-leads/{jobLeadId}/nudges", { params: { path: { jobLeadId: lead } }, body: { version } }));
    const followUpOn = gone === "later" ? localDay(2, new Date(), zone) : null;
    return unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: lead } }, body: { version, followUpOn } }));
  }
  if (gone === "closed") { // Not a fit
    const applicationId = it.refs.applicationId ?? "";
    return unwrap(await api.POST("/v1/applications/{applicationId}/move", {
      params: { path: { applicationId } }, body: { version: it.refs.applicationVersion ?? 0, stage: "rejected", reason: "not_qualified" },
    }));
  }
  return unwrap(await api.POST("/v1/today/marks", { body: { key: it.key, mark: gone, ...(gone === "later" ? { later: later ?? "tomorrow" } : {}) } }));
}

export function useTodayChoices(zone?: string) {
  const queryClient = useQueryClient();
  const refresh = async (it: TodayItem) => {
    await queryClient.invalidateQueries({ queryKey: todayKey });
    if (it.kind === "task") void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    if (it.kind === "lead_follow_up") void queryClient.invalidateQueries({ queryKey: jobLeadsKey });
    if (it.refs.applicationId) void queryClient.invalidateQueries({ queryKey: ["applications"] });
  };
  const choose = useMutation({
    mutationFn: (c: Choice) => send(c, zone),
    onMutate: async ({ it, gone, later }) => {
      await queryClient.cancelQueries({ queryKey: todayKey });
      queryClient.setQueriesData<TodayList>({ queryKey: todayKey }, (list) => list && without(list, it, gone, later !== "later_today"));
    },
    onSettled: (_data, _error, { it }) => refresh(it),
  });
  const undo = useMutation({
    mutationFn: async (it: TodayItem) => { unwrap(await api.DELETE("/v1/today/marks", { params: { query: { key: it.key } } })); },
    onSettled: (_data, _error, it) => refresh(it),
  });
  return { choose, undo };
}
