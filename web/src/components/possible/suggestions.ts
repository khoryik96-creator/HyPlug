import { queryOptions } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { jobSuggestionsKey } from "../../api/keys";

const NO_CHECK: Schemas["ScopeCheckProgress"] = { checked: 0, waiting: 0, failed: 0 };

/** The scope check's progress, which an API from before it does not send. */
const sentProgress = (d: { scopeCheck?: Schemas["ScopeCheckProgress"] }): Schemas["ScopeCheckProgress"] | undefined => d.scopeCheck;

/** Whether they may see who could suit a job. */
export const maySuggest = (permissions: readonly Permission[]) =>
  (["matching:read", "candidates:read", "documents:read", "pipeline:read"] as const).every((p) => permissions.includes(p));

/** A job's possible candidates, as known now: asking starts no AI check. */
export const suggestionsQuery = (jobId: string) => queryOptions({
  queryKey: jobSuggestionsKey(jobId),
  queryFn: async () => {
    const d = unwrap(await api.GET("/v1/matches/suggestions", { params: { query: { jobId } } }));
    // An API from before the scope check (mid-update) sends neither.
    return { ...d, dismissed: Array.isArray(d.dismissed) ? d.dismissed : [], scopeCheck: sentProgress(d) ?? NO_CHECK };
  },
});
