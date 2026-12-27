// A company, its jobs and its contacts, as its own page and what is beside a
// list read them (the same questions to the server, so each is asked once).
import { queryOptions, useQuery } from "@tanstack/react-query";

import { api, type JobOrderSummary, unwrap } from "../api/client";
import { companyKey, contactsKey, jobsKey } from "../api/keys";

export const companyQuery = (id: string) => queryOptions({
  queryKey: companyKey(id),
  queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } })),
});

export function useJobsOf(companyId: string, enabled = true) {
  return useQuery({
    queryKey: [...jobsKey, "company", companyId], enabled,
    queryFn: async () => unwrap(await api.GET("/v1/jobs", { params: { query: { companyId, limit: 100 } } })).items,
  });
}

/** Worked on now: also while it is on hold (as the lists count them). */
export const isOpenJob = (j: JobOrderSummary) => j.status === "open" || j.status === "on_hold";

export function useContactsOf(companyId: string, enabled = true) {
  return useQuery({
    queryKey: [...contactsKey, "company", companyId], enabled,
    queryFn: async () =>
      unwrap(await api.GET("/v1/contacts", { params: { query: { companyId, limit: 100 } } })).items,
    // Follow emails being verified.
    refetchInterval: (q) => (q.state.data?.some((c) => c.mailboxStatus === "checking") ? 2000 : false),
  });
}
