// Whether the AI is reading a candidate's CV right now (1.176.1): what it
// reads fills in their profile, so editing waits until it is done, and the
// profile is read again once it is, whichever tab is open. Before, only the
// CV & files tab read it again: an edit started on Details was refused as
// "changed since you opened it".
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { api, type Document, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { isReading, isStalled, pollEvery } from "./ReadDetails";
import { withReferencesKey } from "./referenceFiles";

/** The CVs being read that may fill the profile in: not a formatted one, not one stopped. Pure: unit tested. */
export function readingIds(docs: Document[] | undefined, now = Date.now()): string[] {
  return (docs ?? []).filter((d) => d.source !== "formatted" && isReading(d) && !isStalled(d, now)).map((d) => d.id);
}

/** True while the AI reads one of their CVs (enabled: the viewer may see their documents). */
export function useCvReading(candidateId: string, enabled: boolean): boolean {
  const queryClient = useQueryClient();
  // The same list as CV & files, so it is read once for both.
  const docs = useQuery({
    queryKey: withReferencesKey(candidateId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId }, query: { references: true } } })).items,
    refetchInterval: (query) => pollEvery(query.state.data),
    enabled,
  });
  const now = readingIds(docs.data).join(" ");
  const before = useRef(now);
  useEffect(() => {
    const still = now.split(" ");
    const done = before.current.split(" ").some((id) => id && !still.includes(id));
    before.current = now;
    if (done) void queryClient.invalidateQueries({ queryKey: candidateKey(candidateId) });
  }, [now, candidateId, queryClient]);
  return now !== "";
}
