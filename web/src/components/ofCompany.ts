// A company, its jobs, its contacts, its terms and its benefits, as its own
// page, what is beside a list and Bola's answers (1.299.0) read them (the same
// questions to the server, so each is asked once).
import { queryOptions, useQuery } from "@tanstack/react-query";

import { api, type JobOrderSummary, unwrap } from "../api/client";
import { companyBenefitsKey, companyKey, companyTermsKey, contactsKey, jobsKey } from "../api/keys";

export const companyQuery = (id: string) => queryOptions({
  queryKey: companyKey(id),
  queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } })),
});

export const termsQuery = (companyId: string) => queryOptions({
  queryKey: companyTermsKey(companyId),
  queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/terms", { params: { path: { companyId } } })),
});

export const benefitsQuery = (companyId: string) => queryOptions({
  queryKey: companyBenefitsKey(companyId),
  queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/benefits", { params: { path: { companyId } } })),
});

export function useJobsOf(companyId: string) {
  return useQuery({
    queryKey: [...jobsKey, "company", companyId],
    queryFn: async () => unwrap(await api.GET("/v1/jobs", { params: { query: { companyId, limit: 100 } } })).items,
  });
}

/** Those worked on now, also while on hold (as the lists count them), the open ones first: asked for by themselves, as an old one can stand behind a hundred that are over. */
export const openJobsQuery = (companyId: string) => queryOptions({
  queryKey: [...jobsKey, "company", companyId, "open"],
  queryFn: async (): Promise<JobOrderSummary[]> => {
    const pages = await Promise.all((["open", "on_hold"] as const).map(async (status) =>
      unwrap(await api.GET("/v1/jobs", { params: { query: { companyId, status, limit: 100 } } })).items));
    return pages.flat();
  },
});

export const useOpenJobsOf = (companyId: string, enabled = true) => useQuery({ ...openJobsQuery(companyId), enabled });

export const contactsQuery = (companyId: string) => queryOptions({
  queryKey: [...contactsKey, "company", companyId],
  queryFn: async () => unwrap(await api.GET("/v1/contacts", { params: { query: { companyId, limit: 100 } } })).items,
});

export function useContactsOf(companyId: string, enabled = true) {
  return useQuery({
    ...contactsQuery(companyId), enabled,
    // Follow emails being verified.
    refetchInterval: (q) => (q.state.data?.some((c) => c.mailboxStatus === "checking") ? 2000 : false),
  });
}
