import { useQuery } from "@tanstack/react-query";

import { api, unwrap } from "../api/client";
import { usedValuesKey } from "../api/keys";

const NONE = { tags: [], skills: [], industries: [], specializations: [], certifications: [] };

/** The used values, and whether they have been asked for yet (in, or failed). */
export function useUsedValuesQuery() {
  const q = useQuery({
    queryKey: usedValuesKey,
    queryFn: async () => unwrap(await api.GET("/v1/candidates/used-values")),
    staleTime: 60_000,
  });
  return { values: q.data ?? NONE, settled: !q.isPending };
}

/** Tags, skills, industries, specializations and certifications already used, for suggestions. */
export function useUsedValues() {
  return useUsedValuesQuery().values;
}
